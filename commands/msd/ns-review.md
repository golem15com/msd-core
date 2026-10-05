---
name: msd-quality
description: "quality gates | code review debug audit security eval ui"
argument-hint: ""
allowed-tools:
  - Read
  - Skill
requires: [code-review, audit-uat, secure-phase, eval-review, ui-review, validate-phase, debug, forensics, audit-fix, review, ui-phase]
---

Route to the appropriate quality / review skill based on the user's intent.
`msd-code-review-fix` was absorbed by `msd-code-review --fix` in #2790.

| User wants | Invoke |
|---|---|
| Review code for quality and correctness | msd-code-review |
| Auto-fix code review findings | msd-code-review --fix |
| Audit UAT / acceptance testing | msd-audit-uat |
| Security review of a phase | msd-secure-phase |
| Evaluate AI response quality | msd-eval-review |
| Review UI for design and accessibility | msd-ui-review |
| Validate phase outputs | msd-validate-phase |
| Debug a failing feature or error | msd-debug |
| Forensic investigation of a broken system | msd-forensics |
| Autonomous audit-to-fix pipeline | msd-audit-fix |
| Cross-AI peer review of plans | msd-review |
| Generate a UI design contract | msd-ui-phase |

Invoke the matched skill directly using the Skill tool.
