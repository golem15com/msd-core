# Instructions for MSD

- Use the msd-core skill when the user asks for MSD or uses a `msd-*` command.
- Treat `/msd-...` or `msd-...` as command invocations and load the matching file from `.github/skills/msd-*`.
- When a command says to spawn a subagent, prefer a matching custom agent from `.github/agents`.
- Do not apply MSD workflows unless the user explicitly asks for them.
- After completing any `msd-*` command (or any deliverable it triggers: feature, bug fix, tests, docs, etc.), ALWAYS: (1) offer the user the next step by prompting via `ask_user`; repeat this feedback loop until the user explicitly indicates they are done.
