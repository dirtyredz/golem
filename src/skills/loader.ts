/**
 * Loads authored skills from `data/skills/` and writes new ones there. A skill is a plain ESM
 * module (`<id>.mjs`) exporting `{ signature, run }` (see `signature.ts`); the loader imports it,
 * validates the shape, and registers it in a `SignatureIndex`. Authoring writes the code to disk
 * and imports it back through the same path, so an authored skill and a shipped one are loaded
 * identically. Re-authoring the same id busts the ESM cache with a version query.
 *
 * `data/skills/` is version-controlled (one file per skill); the loader never touches
 * `data/runtime/`.
 */

import { mkdir, readFile, readdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

import { SignatureIndex, type SkillModule } from "./signature.js";

function validate(id: string, mod: unknown): SkillModule {
  if (typeof mod !== "object" || mod === null) {
    throw new Error(`skill ${id}: module is not an object`);
  }
  const m = mod as Record<string, unknown>;
  const sig = m["signature"];
  if (typeof sig !== "object" || sig === null) {
    throw new Error(`skill ${id}: missing 'signature' export`);
  }
  const s = sig as Record<string, unknown>;
  if (
    typeof s["id"] !== "string" ||
    typeof s["description"] !== "string" ||
    !Array.isArray(s["args"])
  ) {
    throw new Error(`skill ${id}: signature must have id, description, args[]`);
  }
  if (s["id"] !== id) {
    throw new Error(`skill ${id}: signature id "${String(s["id"])}" does not match filename`);
  }
  if (typeof m["run"] !== "function") {
    throw new Error(`skill ${id}: missing 'run' function export`);
  }
  return mod as SkillModule;
}

let importVersion = 0;

async function importSkill(filePath: string, id: string): Promise<SkillModule> {
  // Bust the ESM cache so a rewritten skill is re-read rather than served stale.
  const url = `${pathToFileURL(filePath).href}?v=${importVersion++}`;
  const mod: unknown = await import(url);
  return validate(id, mod);
}

/** Read every `*.mjs` in `dir` into a fresh index. A missing directory yields an empty index. */
export async function loadSkills(
  dir: string,
  log: (line: string) => void,
): Promise<SignatureIndex> {
  const index = new SignatureIndex();
  let entries: string[];
  try {
    entries = await readdir(dir);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return index;
    throw error;
  }
  for (const entry of entries) {
    if (!entry.endsWith(".mjs")) continue;
    const id = entry.slice(0, -".mjs".length);
    try {
      index.set(await importSkill(join(dir, entry), id));
    } catch (error) {
      log(`skill load failed (${entry}): ${(error as Error).message}`);
    }
  }
  return index;
}

/**
 * Write an authored skill to `data/skills/<id>.mjs`, import it, register it in `index`, and return
 * the module. Overwrites an existing skill of the same id (the repair loop's rewrite path).
 */
export async function writeSkill(
  dir: string,
  id: string,
  code: string,
  index: SignatureIndex,
): Promise<SkillModule> {
  if (!/^[a-z0-9_-]+$/i.test(id)) throw new Error(`skill id "${id}" is not a safe filename`);
  await mkdir(dir, { recursive: true });
  const filePath = join(dir, `${id}.mjs`);
  await writeFile(filePath, code, "utf8");
  const module = await importSkill(filePath, id);
  index.set(module);
  return module;
}

/** Read a skill's source back, for feeding the previous body to the repair prompt. */
export async function readSkillSource(dir: string, id: string): Promise<string | null> {
  try {
    return await readFile(join(dir, `${id}.mjs`), "utf8");
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return null;
    throw error;
  }
}
