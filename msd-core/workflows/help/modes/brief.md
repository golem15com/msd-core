Apply response_language to all user-facing prose — narration between tool calls, status updates, progress notes, and findings included; preserve code, paths, and identifiers.

<purpose>
One-liner refresher for returning users. Output ONLY the `<reference>` content below. No additions.
</purpose>

<reference>
**MSD — top commands**

```text
/msd:new-project           Initialize a project (greenfield)
/msd:onboard               Onboard an existing codebase (brownfield)
/msd:map-codebase          Refresh/map codebase intelligence
/msd:plan-phase <N>        Create a phase plan
/msd:execute-phase <N>     Execute a phase
/msd:progress              Where am I, what's next
/msd:quick                 Small ad-hoc task with MSD guarantees
/msd:fast "<task>"         Trivial inline task — no subagents
/msd:debug "<symptom>"     Persistent debug session (survives /clear)
/msd:capture               Save an idea / todo / note
/msd:ship <N>              Open a PR from a completed phase
```

More: `/msd:help` (default tour) · `/msd:help --full` (everything) · `/msd:help <topic>` (one section)
</reference>
