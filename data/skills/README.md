# data/skills — LLM-authored skill library

Generated JavaScript, one file per skill, written by the planner against the `src/adapter/` API
and stored here on first success (Voyager loop). Version-controlled so the library survives
process restarts and is diffable. Skills are executed by `src/skills/`, never read into a prompt
beyond their signature line. Must never contain a Minecraft name — the adapter only ever handed
the author opaque IDs.

Empty until ROADMAP P2.
