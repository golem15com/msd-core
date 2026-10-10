# Verifier UAT Evidence

> Loaded by `agents/msd-verifier.md` at Step 8b, only when the phase directory holds a
> `*-UAT.md`. A human who already ran a check is evidence. Re-asking for it on every
> verifier re-run — after a gap-closure plan, or after a covered file drifted — is the
> loop this gate exists to end. `msd_run` is the launcher shim from the agent's Step 1.

## 1. Read the evidence

Pass the ROOT-relative implementation files you are about to declare in `covered_files`:

```bash
msd_run query verification.uat-evidence "$PHASE_DIR" {impl file}...
```

The result carries `rows` (each UAT row: `test`, `name`, `result`, `passing`, `expected`),
`recorded_at` (when the UAT file last changed), and `changed_since_uat` (covered
implementation files modified, or gone, AFTER the UAT was recorded). An empty `uat_file`
means there is no UAT evidence — skip this gate.

## 2. Settle each Step 8 human item against its row

Match by meaning, not by wording: a row covers an item when a human performing the row's
check would have observed what the item asks for.

| Row for the item | `changed_since_uat` | Outcome |
|---|---|---|
| `passing: true` | empty, or no changed file bears on what the row exercised | **Verified by human UAT.** Remove the item from the human verification list. Record it under `human_verified` (below) and mark the truth `✓ VERIFIED (human UAT, row N)`. |
| `passing: true` | a changed file bears on what the row exercised | **Re-test.** Keep the item in `human_verification` with `retest_reason` naming the file and `recorded_at`. Use the row's exact `name` as the item's `test`. |
| not passing (`pending`, `issue`, `blocked`, `skipped`, `missing`) | any | Ordinary human item. Use the row's exact `name` as `test`; no `retest_reason`. |
| no row | any | Ordinary new human item. |

Rules:

- **Unsure whether a changed file affects a row → re-test.** A changed file you cannot
  rule out is a changed file that bears on it. Real change still costs a re-test.
- **A pass is only ever withdrawn with a reason.** `retest_reason` is what lets the UAT
  writer reset that row; an item re-listed without one leaves the recorded pass in place.
- A `⚠️ PRESENT_BEHAVIOR_UNVERIFIED` truth whose row passed on unchanged code has directly
  observed behavior: it is VERIFIED by that row and leaves `behavior_unverified_items`.
- Step 9 then runs on what is LEFT. If every human item was verified by UAT, the human
  verification section is empty and the ordinary tree yields `passed` (or `gaps_found`).
- Never write or edit `*-UAT.md`. The orchestrator merges your `human_verification` items
  into it with `verification.seed-uat`, which keeps every recorded result.

## 3. Frontmatter

```yaml
human_verified: # Only if UAT evidence settled at least one item
  - test: "Exact UAT row name"
    uat_row: 3
    recorded_at: "ISO time from uat-evidence"
human_verification: # Only if status: human_needed
  - test: "Exact UAT row name"
    expected: "What should happen"
    why_human: "Why can't verify programmatically"
    retest_reason: "src/auth/session.ts changed after the UAT pass (2026-10-05T…)" # ONLY for a row that had passed
```
