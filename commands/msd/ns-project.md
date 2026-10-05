---
name: msd-project
description: "project lifecycle | milestones audits summary"
argument-hint: ""
allowed-tools:
  - Read
  - Skill
requires: [new-project, onboard, new-milestone, complete-milestone, audit-milestone, milestone-summary, import, ingest-docs, profile-user, review-backlog]
---

Route to the appropriate project / milestone skill based on the user's intent.
`msd-plan-milestone-gaps` was deleted by #2790 — gap planning now happens
inline as part of `msd-audit-milestone`'s output.

| User wants | Invoke |
|---|---|
| Start a new project | msd-new-project |
| Onboard an existing codebase | msd-onboard |
| Create a new milestone | msd-new-milestone |
| Complete the current milestone | msd-complete-milestone |
| Audit a milestone for issues | msd-audit-milestone |
| Summarize milestone status | msd-milestone-summary |
| Import an external plan | msd-import |
| Bootstrap planning from existing docs | msd-ingest-docs |
| Generate a developer profile | msd-profile-user |
| Review and promote backlog items | msd-review-backlog |

Invoke the matched skill directly using the Skill tool.
