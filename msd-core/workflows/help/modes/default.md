Apply response_language to all user-facing prose — narration between tool calls, status updates, progress notes, and findings included; preserve code, paths, and identifiers.

<purpose>
One-page newcomer-oriented tour of MSD Core. Output ONLY the `<reference>` content below. No additions.
</purpose>

<reference>
# MSD Core — Make Software Done.

Plan-driven development for solo agentic work with Claude Code. MSD Core turns a vague idea into a hierarchical plan, then executes it phase by phase with state tracking and atomic commits.

## Start here (3 commands)

```text
/msd:new-project        # Greenfield: questioning → research → requirements → roadmap
/msd:onboard            # Existing codebase: map → ingest docs → initialize planning
/msd:plan-phase 1       # Create a detailed plan for phase 1
/msd:execute-phase 1    # Execute all plans in the phase
```

Existing codebase? Run `/msd:onboard` to map the repo, ingest existing docs, and initialize planning safely.

## Common commands

| Command | Purpose |
|---|---|
| `/msd:progress` | Where am I, what's next — also routes freeform intent with `--do "..."` |
| `/msd:quick` | Small ad-hoc task with MSD guarantees (planning dir + atomic commit) |
| `/msd:fast "<task>"` | Trivial inline change — no subagents, ≤3 file edits |
| `/msd:discuss-phase <N>` | Capture vision and decisions before planning |
| `/msd:debug "<symptom>"` | Persistent debug session, survives `/clear` |
| `/msd:capture` | Save an idea, todo, note, seed, or backlog item |
| `/msd:verify-work <N>` | Conversational UAT for a completed phase |
| `/msd:ship <N>` | Open a PR from a completed phase |
| `/msd:help --full` | Complete reference (every command, every flag) |

## Want more?

```text
/msd:help --brief         # 10-line refresher of top commands
/msd:help --full          # complete reference
/msd:help <topic>         # one section only — see topics below
/msd:help --brief <topic> # compact scoped lookup — signature + one-line summary
```

Topics: `workflow` · `planning` · `execute` · `quick` · `debug` · `capture` · `ship` · `config` · `milestones` · `spike` · `sketch` · `review` · `audit` · `progress`

## Update MSD

```bash
npx @golem15/msd-core@latest
```
</reference>
