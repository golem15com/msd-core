---
name: msd:verify-phase-bulk
description: Triage and run remaining UATs across all human_needed phases in one session
argument-hint: "[phases, e.g., '10.1,10.2,12'] [--auto-only] [--decisions-only] [--browser] [--ws <name>]"
allowed-tools:
  - Read
  - Bash
  - Glob
  - Grep
  - Edit
  - Write
  - Agent
requires: [verify-work, audit-uat, plan-phase]
---
<objective>
Clear remaining UAT and human-verification items across multiple `human_needed` phases in a single run — eliminating per-phase `/msd:verify-work` boilerplate.

Purpose: Separate checks an agent can verify automatically (CLI/tests/git/scripts, and optionally headless browser) from one-shot policy/prohibition decisions and grouped live-environment checks, then bulk-canonicalize every phase whose UAT passes.

Output: Updated `*-UAT.md` and canonicalized `*-VERIFICATION.md` files across all targeted phases, plus a single scoreboard of newly passed phases, remaining manual items, and any phases needing `/msd:plan-phase <N> --gaps`.
</objective>

<execution_context>
@~/.claude/msd-core/workflows/verify-phase-bulk.md
@~/.claude/msd-core/references/ui-brand.md
</execution_context>

<context>
Arguments: $ARGUMENTS (optional)
- `[phases]`: comma- or space-separated phase numbers (e.g., `10.1,10.2,12`). Omit to target all `human_needed` phases in the active milestone.
- `--auto-only`: execute only automated CLI/test/git checks and canonicalize any phases that reach 0 pending.
- `--decisions-only`: run only the single-shot batch decisions and prohibition sign-offs pass.
- `--browser`: also execute headless/browser-automatable checks grouped by target app.
- `--ws <name>`: target workstream.
</context>

<process>
Execute the bulk verification workflow end-to-end.
Preserve all canonicalization gates (`verification.canonicalize-uat` and `phase uat-passed --require-verification`) — never hand-edit `status: passed` into `VERIFICATION.md`.
</process>
