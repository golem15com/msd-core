---
name: msd-ideate
description: "exploration capture | explore sketch spike spec capture"
argument-hint: ""
allowed-tools:
  - Read
  - Skill
requires: [capture, explore, sketch, spike, spec-phase]
---

Route to the appropriate exploration / capture skill based on the user's intent.
`msd-note`, `msd-add-todo`, `msd-add-backlog`, and `msd-plant-seed` were folded
into `msd-capture` (with `--note`, default, `--backlog`, `--seed` modes) by
#2790. The capture target lists pending todos via `--list`.

| User wants | Invoke |
|---|---|
| Explore an idea or opportunity | msd-explore |
| Sketch out a rough design or plan | msd-sketch |
| Time-boxed technical spike | msd-spike |
| Write a spec for a phase | msd-spec-phase |
| Capture a thought (todo / note / backlog / seed) | msd-capture |

Invoke the matched skill directly using the Skill tool.
