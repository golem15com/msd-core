---
name: msd-workflow
description: "workflow | discuss plan execute verify phase progress"
argument-hint: ""
allowed-tools:
  - Read
  - Skill
requires: [discuss-phase, spec-phase, plan-phase, execute-phase, verify-work, phase, progress, next, ultraplan-phase, plan-review-convergence, add-tests, ai-integration-phase, autonomous, fast, mvp-phase, quick, quick-batch]
---

Route to the appropriate phase-pipeline skill based on the user's intent.
Sub-skill names below are post-#2790 consolidated targets — `msd-phase`
absorbs the former add/insert/remove/edit-phase commands and `msd-progress`
absorbs the former next/do workflow-advance commands. The reclaimed
`msd-next` target is the state-aware smart-entry launcher, not the retired
workflow-advance command.

| User wants | Invoke |
|---|---|
| Gather context before planning | msd-discuss-phase |
| Clarify what a phase delivers | msd-spec-phase |
| Create a PLAN.md | msd-plan-phase |
| Execute plans in a phase | msd-execute-phase |
| Verify built features through UAT | msd-verify-work |
| Add / insert / remove / edit a phase | msd-phase |
| Advance to the next logical step | msd-progress |
| Open the state-aware smart-entry launcher | msd-next |
| Offload planning to the ultraplan cloud | msd-ultraplan-phase |
| Cross-AI plan review convergence loop | msd-plan-review-convergence |
| Generate tests for a completed phase | msd-add-tests |
| Design an AI-integration phase | msd-ai-integration-phase |
| Run all remaining phases autonomously | msd-autonomous |
| Execute a trivial task inline | msd-fast |
| Plan a phase as a vertical MVP slice | msd-mvp-phase |
| Execute a quick task with MSD guarantees | msd-quick |
| Batch several quick-shaped tasks together | msd-quick-batch |

Invoke the matched skill directly using the Skill tool.
