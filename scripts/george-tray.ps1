# George tray app — the easy on/off switch for the agent (docs/BACKLOG.md "Easy on/off control").
#
# A hidden system-tray application (no console window) that runs George as a managed child:
#   cmd.exe /c "npm run dev >> <log> 2>&1"      from the repo root
# with a right-click menu: Start / Stop / Restart / Open viewer / View log / Quit.
#
# Stop is GRACEFUL: it runs `npm run stop`, which asks the running process (over its loopback
# control endpoint, src/runner/control.ts) to flush and close, and only falls back to a hard
# tree-kill if that does not answer. Quit stops George the same way and then exits the tray.
# A crashed child is restarted after a short delay unless the user stopped it.
#
# Mirrors ~/.claude/scripts/claude-rc-tray.ps1. Launch hidden with `npm run tray` (or a Startup
# shortcut to `powershell -WindowStyle Hidden -File scripts\george-tray.ps1`).

Set-StrictMode -Off
$ErrorActionPreference = 'Continue'

# --- Paths ---------------------------------------------------------------
$ScriptDir = Split-Path -Parent $MyInvocation.MyCommand.Path
$RepoDir   = Split-Path -Parent $ScriptDir
$LogDir    = Join-Path $env:LOCALAPPDATA 'Golem'
$LogFile   = Join-Path $LogDir 'george.log'   # the child's stdout/stderr; "View log" opens this
$TrayLog   = Join-Path $LogDir 'tray.log'     # the tray app's own management log (separate writer)
$IconFile  = Join-Path $ScriptDir 'george.ico'

New-Item -ItemType Directory -Force $LogDir | Out-Null

function Write-TrayLog {
    param([string]$Message)
    try {
        $stamp = Get-Date -Format 'yyyy-MM-dd HH:mm:ss'
        Add-Content -Path $TrayLog -Value "[tray $stamp] $Message" -Encoding utf8 -ErrorAction SilentlyContinue
    } catch { }
}

# Read one key from the repo's .env (falls back to .env.example, then the default).
function Get-EnvValue {
    param([string]$Key, [string]$Default)
    foreach ($file in @((Join-Path $RepoDir '.env'), (Join-Path $RepoDir '.env.example'))) {
        if (Test-Path $file) {
            foreach ($line in Get-Content $file) {
                if ($line -match "^\s*$Key\s*=\s*(.*?)\s*$" -and $matches[1] -ne '') { return $matches[1] }
            }
        }
    }
    return $Default
}
$ViewerPort = Get-EnvValue 'VIEWER_PORT' '3007'

# --- Single-instance guard ----------------------------------------------
$script:Mutex = $null
try {
    $created = $false
    $script:Mutex = New-Object System.Threading.Mutex($true, 'Global\GolemGeorgeTray', [ref]$created)
    if (-not $created) {
        $got = $false
        try { $got = $script:Mutex.WaitOne(0) } catch [System.Threading.AbandonedMutexException] { $got = $true }
        if (-not $got) { exit 0 }
    }
} catch {
    Write-TrayLog "mutex creation failed: $($_.Exception.Message)"
}

Write-TrayLog "tray starting (pid $PID)"

# --- WinForms ------------------------------------------------------------
Add-Type -AssemblyName System.Windows.Forms
Add-Type -AssemblyName System.Drawing
[System.Windows.Forms.Application]::EnableVisualStyles()

# --- State ---------------------------------------------------------------
$script:Child       = $null      # System.Diagnostics.Process of the managed child
$script:UserStopped = $true      # start stopped; the user clicks Start (or we auto-start below)
$script:RestartAt   = $null
$AutoStart = $true               # start George as soon as the tray comes up

function Invoke-Hidden {
    param([string]$File, [string]$Arguments, [switch]$Wait)
    $psi = New-Object System.Diagnostics.ProcessStartInfo
    $psi.FileName = $File
    $psi.Arguments = $Arguments
    $psi.WorkingDirectory = $RepoDir
    $psi.UseShellExecute = $false
    $psi.CreateNoWindow = $true
    $psi.WindowStyle = [System.Diagnostics.ProcessWindowStyle]::Hidden
    $p = [System.Diagnostics.Process]::Start($psi)
    if ($Wait) { $p.WaitForExit() }
    return $p
}

function Invoke-TaskKillTree {
    param([int]$ProcessId)
    if ($ProcessId -le 0) { return }
    try {
        $p = Start-Process -FilePath 'taskkill.exe' -ArgumentList @('/PID', "$ProcessId", '/T', '/F') `
            -WindowStyle Hidden -Wait -PassThru -ErrorAction Stop
        Write-TrayLog "taskkill /PID $ProcessId /T /F -> exit $($p.ExitCode)"
    } catch {
        Write-TrayLog "taskkill /PID $ProcessId failed: $($_.Exception.Message)"
    }
}

# --- Start / stop the managed child --------------------------------------
function Start-George {
    try {
        # Rotate the log if it has grown past ~5 MB.
        if ((Test-Path $LogFile) -and ((Get-Item $LogFile).Length -gt 5MB)) {
            Move-Item $LogFile "$LogFile.old" -Force -ErrorAction SilentlyContinue
        }
        $script:Child = Invoke-Hidden 'cmd.exe' "/c `"npm run dev >> `"$LogFile`" 2>&1`""
        $script:RestartAt = $null
        $script:UserStopped = $false
        Write-TrayLog "started George child pid $($script:Child.Id)"
    } catch {
        $script:Child = $null
        Write-TrayLog "Start-George failed: $($_.Exception.Message)"
    }
}

# Graceful first (`npm run stop` flushes the label table and closes the link), hard kill second.
function Stop-George {
    $script:UserStopped = $true
    $script:RestartAt = $null
    try {
        Write-TrayLog "running npm run stop"
        $stopper = Invoke-Hidden 'cmd.exe' "/c `"npm run stop >> `"$LogFile`" 2>&1`""
        if (-not $stopper.WaitForExit(30000)) { Write-TrayLog "npm run stop did not finish in 30 s" }
    } catch {
        Write-TrayLog "Stop-George: npm run stop failed: $($_.Exception.Message)"
    }
    try {
        if ($script:Child -ne $null) {
            $alive = $false
            try { $alive = -not $script:Child.HasExited } catch { $alive = $false }
            if ($alive) {
                Write-TrayLog "child still alive after graceful stop; killing tree"
                Invoke-TaskKillTree -ProcessId $script:Child.Id
            }
        }
    } catch {
        Write-TrayLog "Stop-George: kill failed: $($_.Exception.Message)"
    }
    $script:Child = $null
}

if ($AutoStart) { Start-George }

# --- Tray icon -----------------------------------------------------------
$icon = $null
if (Test-Path $IconFile) {
    try { $icon = New-Object System.Drawing.Icon($IconFile) } catch { $icon = $null }
}
if ($icon -eq $null) { $icon = [System.Drawing.SystemIcons]::Application }

$notify = New-Object System.Windows.Forms.NotifyIcon
$notify.Icon = $icon
$notify.Text = 'George (golem agent)'
$notify.Visible = $true

# --- Context menu --------------------------------------------------------
$menu = New-Object System.Windows.Forms.ContextMenuStrip

$statusItem = New-Object System.Windows.Forms.ToolStripMenuItem
$statusItem.Enabled = $false
$statusItem.Text = 'Status: starting...'

$startItem = New-Object System.Windows.Forms.ToolStripMenuItem
$startItem.Text = 'Start'
$startItem.Add_Click({ Write-TrayLog "menu: Start"; if ($script:Child -eq $null) { Start-George } })

$stopItem = New-Object System.Windows.Forms.ToolStripMenuItem
$stopItem.Text = 'Stop'
$stopItem.Add_Click({ Write-TrayLog "menu: Stop"; Stop-George })

$restartItem = New-Object System.Windows.Forms.ToolStripMenuItem
$restartItem.Text = 'Restart'
$restartItem.Add_Click({ Write-TrayLog "menu: Restart"; Stop-George; Start-George })

$viewerItem = New-Object System.Windows.Forms.ToolStripMenuItem
$viewerItem.Text = 'Open viewer'
$viewerItem.Add_Click({
    try { Start-Process "http://localhost:$ViewerPort" }
    catch { Write-TrayLog "Open viewer failed: $($_.Exception.Message)" }
})

$logItem = New-Object System.Windows.Forms.ToolStripMenuItem
$logItem.Text = 'View log'
$logItem.Add_Click({
    try {
        if (-not (Test-Path $LogFile)) { New-Item -ItemType File -Force $LogFile | Out-Null }
        Start-Process -FilePath 'notepad.exe' -ArgumentList "`"$LogFile`""
    } catch { Write-TrayLog "View log failed: $($_.Exception.Message)" }
})

$quitItem = New-Object System.Windows.Forms.ToolStripMenuItem
$quitItem.Text = 'Quit (stops George)'
$quitItem.Add_Click({
    Write-TrayLog "menu: Quit"
    try { $script:Timer.Stop() } catch { }
    Stop-George
    try { $notify.Visible = $false; $notify.Dispose() } catch { }
    [System.Windows.Forms.Application]::Exit()
})

[void]$menu.Items.Add($statusItem)
[void]$menu.Items.Add((New-Object System.Windows.Forms.ToolStripSeparator))
[void]$menu.Items.Add($startItem)
[void]$menu.Items.Add($stopItem)
[void]$menu.Items.Add($restartItem)
[void]$menu.Items.Add((New-Object System.Windows.Forms.ToolStripSeparator))
[void]$menu.Items.Add($viewerItem)
[void]$menu.Items.Add($logItem)
[void]$menu.Items.Add((New-Object System.Windows.Forms.ToolStripSeparator))
[void]$menu.Items.Add($quitItem)
$notify.ContextMenuStrip = $menu

# --- Auto-restart / status timer -----------------------------------------
$script:Timer = New-Object System.Windows.Forms.Timer
$script:Timer.Interval = 3000
$script:Timer.Add_Tick({
    try {
        $running = $false
        if ($script:Child -ne $null) {
            try { $running = -not $script:Child.HasExited } catch { $running = $false }
        }

        if (-not $running -and -not $script:UserStopped) {
            if ($script:RestartAt -eq $null) {
                $code = 'n/a'
                try { if ($script:Child -ne $null) { $code = $script:Child.ExitCode } } catch { }
                $script:RestartAt = (Get-Date).AddSeconds(15)
                Write-TrayLog "George exited (code $code); restarting at $($script:RestartAt.ToString('HH:mm:ss'))"
            } elseif ((Get-Date) -ge $script:RestartAt) {
                Start-George
            }
        }

        if ($running) {
            $statusItem.Text = "Status: running (PID $($script:Child.Id))"
        } elseif ($script:UserStopped) {
            $statusItem.Text = 'Status: stopped'
        } elseif ($script:RestartAt -ne $null) {
            $statusItem.Text = "Status: restarting at $($script:RestartAt.ToString('HH:mm:ss'))"
        } else {
            $statusItem.Text = 'Status: starting...'
        }
        $startItem.Enabled = -not $running
        $stopItem.Enabled = $running
    } catch {
        Write-TrayLog "timer tick error: $($_.Exception.Message)"
    }
})
$script:Timer.Start()

try {
    $notify.ShowBalloonTip(3000, 'George', 'George tray is running; right-click the icon to control it', [System.Windows.Forms.ToolTipIcon]::Info)
} catch { }

Write-TrayLog "tray ready; entering message loop"

# --- Message pump --------------------------------------------------------
$appContext = New-Object System.Windows.Forms.ApplicationContext
try {
    [System.Windows.Forms.Application]::Run($appContext)
} finally {
    try { $notify.Visible = $false; $notify.Dispose() } catch { }
    try { if ($script:Mutex -ne $null) { $script:Mutex.ReleaseMutex(); $script:Mutex.Dispose() } } catch { }
    Write-TrayLog "tray exited (pid $PID)"
}
