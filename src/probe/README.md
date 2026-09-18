# src/probe — learnability probe

What the project produces. Runs offline over `src/memory/` and the outcome log; it is one of only
two modules allowed to resolve opaque IDs through the adapter's relabeling table.

- **Calibration (Minecraft):** score learned lessons and tags against ground truth — which hazards,
  drops, recipes, and entity behaviours were discovered, how fast, and how many deaths each cost.
  Ground truth from `minecraft-data` plus a hand-written behaviour table.
- **QA report (Minecraft first, EvilEye later):** a first-time-player write-up from the log —
  confusing mechanics, dead-ends, missing feedback or affordances, difficulty spikes, unintended
  exploits, "couldn't figure out how to progress."

Planned files: `groundtruth.ts`, `score.ts`, `report.ts`. Lands in ROADMAP P5; EvilEye in P6.
