---
name: msd-context
description: "codebase intel | map graphify docs learnings mempalace"
argument-hint: ""
allowed-tools:
  - Read
  - Skill
requires: [map-codebase, graphify, docs-update, extract-learnings, mempalace-recall, mempalace-capture]
---

Route to the appropriate codebase-intelligence skill based on the user's intent.
`msd-scan` and `msd-intel` were folded into `msd-map-codebase` flags by #2790.

| User wants | Invoke |
|---|---|
| Map the full codebase structure | msd-map-codebase |
| Quick lightweight codebase scan | msd-map-codebase --fast |
| Query mapped intelligence files | msd-map-codebase --query |
| Generate a knowledge graph | msd-graphify |
| Update project documentation | msd-docs-update |
| Extract learnings from a completed phase | msd-extract-learnings |
| Recall prior decisions and patterns before planning | msd-mempalace-recall |
| File a phase artifact into MemPalace | msd-mempalace-capture |

Invoke the matched skill directly using the Skill tool.
