---
id: 129
title: Issue-Driven Orchestration Guide
group: v1.41.0 Features
---

**Purpose:** Document a recipe for driving the full MSD workflow from a GitHub / Linear / Jira issue, mapping tracker-centric concepts onto existing MSD primitives.

**Document:** [`docs/issue-driven-orchestration.md`](issue-driven-orchestration.md)

**Covered workflow:**
1. Create an isolated workspace per issue (`/msd-workspace --new`)
2. Run the manager dashboard to get oriented (`/msd-manager`)
3. Execute autonomously (`/msd-autonomous`)
4. Verify and review (`/msd-verify-work`, `/msd-review`)
5. Ship and close the issue (`/msd-ship`)

No new commands or daemon process — purely a documentation artifact that maps existing primitives onto a tracker-driven workflow.

**Reference issue:** [#2840](https://github.com/open-gsd/gsd-core/pull/2840)
