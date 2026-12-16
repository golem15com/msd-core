@~/.claude/msd-core/references/response-language-directive.md

<purpose>
Triage, auto-verify, batch-decide, and bulk-canonicalize remaining UATs across all `human_needed` phases in one run — without repeating per-phase `/msd:verify-work` boilerplate.
</purpose>

<process>

<step name="initialize" priority="first">
Bootstrap `msd_run`, parse flags, and harvest project state:

```bash
_MSD_SHIM_NAME="msd-tools.cjs"; _MSD_RUNTIME_ROOT="${RUNTIME_DIR:-$(git rev-parse --show-toplevel 2>/dev/null || pwd)}"; MSD_TOOLS="${_MSD_RUNTIME_ROOT}/msd-core/bin/${_MSD_SHIM_NAME}"; _msd_at() { for _p; do if [ -f "$_p" ]; then MSD_TOOLS="$_p"; return 0; fi; done; return 1; }; _msd_id_ok() { case "$("$1" runtime-identity --raw 2>/dev/null || true)" in '{"packageName":"@golem15/msd-core"'*'}') return 0;; *) return 1;; esac; }; _msd_homes() { _msd_at "${CLAUDE_CONFIG_DIR:-$HOME/.claude}/msd-core/bin/${_MSD_SHIM_NAME}" "${CURSOR_CONFIG_DIR:-$HOME/.cursor}/msd-core/bin/${_MSD_SHIM_NAME}" "${CODEX_HOME:-$HOME/.codex}/msd-core/bin/${_MSD_SHIM_NAME}" "${GEMINI_CONFIG_DIR:-$HOME/.gemini}/msd-core/bin/${_MSD_SHIM_NAME}" "${GROK_AGENTS_HOME:-$HOME/.agents}/msd-core/bin/${_MSD_SHIM_NAME}" "${ANTIGRAVITY_CONFIG_DIR:-$HOME/.gemini/antigravity}/msd-core/bin/${_MSD_SHIM_NAME}" "${OPENCODE_CONFIG_DIR:-${XDG_CONFIG_HOME:-$HOME/.config}/opencode}/msd-core/bin/${_MSD_SHIM_NAME}"; }; if _msd_at "${_MSD_RUNTIME_ROOT}/msd-core/bin/${_MSD_SHIM_NAME}" "${_MSD_RUNTIME_ROOT}/.claude/msd-core/bin/${_MSD_SHIM_NAME}" "${_MSD_RUNTIME_ROOT}/.codex/msd-core/bin/${_MSD_SHIM_NAME}"; then msd_run() { node "$MSD_TOOLS" "$@"; }; elif _msd_homes; then msd_run() { node "$MSD_TOOLS" "$@"; }; elif unset -f msd_run; _G="$(command -v msd_run)"; [ -n "$_G" ] && _msd_id_ok "$_G"; then MSD_TOOLS="$_G"; msd_run() { "$MSD_TOOLS" "$@"; }; else echo "ERROR: msd-tools.cjs not found at $MSD_TOOLS and no identity-proving msd_run is on PATH. Run: npx -y @golem15/msd-core@latest --claude --local" >&2; exit 1; fi; MSD_IDENTITY_STATUS=unverified; _msd_id_ok msd_run && MSD_IDENTITY_STATUS=ok; export MSD_IDENTITY_STATUS; [ "$MSD_IDENTITY_STATUS" = ok ] || echo "WARNING: \"$MSD_TOOLS\" did not prove it is @golem15/msd-core - it is either a different package or an @golem15/msd-core older than the runtime-identity verb. See docs/how-to/diagnose-a-foreign-msd-tools.md" >&2; if [ -n "${CLAUDE_ENV_FILE:-}" ] && [ -n "${MSD_TOOLS:-}" ]; then printf "export PATH='%s':\"\$PATH\"\n" "${MSD_TOOLS%/*}" >> "$CLAUDE_ENV_FILE" 2>/dev/null || true; fi

MSD_WS_ARGS=()
if echo "$ARGUMENTS" | grep -qE -- '--ws[[:space:]]+[A-Za-z0-9._-]+'; then
  MSD_WS_NAME=$(echo "$ARGUMENTS" | grep -oE -- '--ws[[:space:]]+[A-Za-z0-9._-]+' | awk '{print $2}')
  MSD_WS_ARGS=(--ws "$MSD_WS_NAME")
fi
AUTO_ONLY=$(echo "$ARGUMENTS" | grep -qE -- '(^|[[:space:]])--auto-only([[:space:]]|$)' && echo "true" || echo "false")
DECISIONS_ONLY=$(echo "$ARGUMENTS" | grep -qE -- '(^|[[:space:]])--decisions-only([[:space:]]|$)' && echo "true" || echo "false")
RUN_BROWSER=$(echo "$ARGUMENTS" | grep -qE -- '(^|[[:space:]])--browser([[:space:]]|$)' && echo "true" || echo "false")
PHASE_FILTER=$(echo "$ARGUMENTS" | sed -E 's/--ws[[:space:]]+[A-Za-z0-9._-]+//g; s/--(auto-only|decisions-only|browser)//g; s/,/ /g' | xargs)

INIT=$(msd_run query init.progress "${MSD_WS_ARGS[@]}")
if [[ "$INIT" == @file:* ]]; then INIT=$(cat "${INIT#@file:}"); fi
AUDIT=$(msd_run query audit-uat --raw "${MSD_WS_ARGS[@]}")
if [[ "$AUDIT" == @file:* ]]; then AUDIT=$(cat "${AUDIT#@file:}"); fi
```

Select target phases from `$INIT.phases[]`:
- If `PHASE_FILTER` is non-empty: include every listed phase (report any unknown phase number).
- Otherwise: include every phase where `verification_status == "human_needed"`.
- Note any phases with `verification_status == "stale"` in a one-line warning (never run `canonicalize-uat` on a `stale` phase — point the user to stale re-verification or digest refresh first).

If no target phases match:
```
### MSD ► BULK VERIFICATION COMPLETE ✓

No `human_needed` phases found in scope.
```
Stop here.
</step>

<step name="harvest_and_classify">
For each target phase:
1. If `{phase_dir}/*-UAT.md` does not exist yet, seed it from `*-VERIFICATION.md`:
   ```bash
   msd_run query verification.seed-uat "$PHASE_DIR"
   ```
2. Read `{phase_dir}/*-UAT.md` and collect every unresolved test block (`result: [pending]`, `result: pending`, `result: blocked`, `result: skipped` without a `reason:`, or `result: issue`).
3. Classify every unresolved row into **four execution lanes**:

| Lane | What belongs here | Handling |
|------|-------------------|----------|
| `auto-cli` | Test suites (`go test`, `npm test`, `pytest`, verification scripts), `git` tag/push/remote checks, `curl`/HTTP assertions, file/config/build checks | **Never ask the human.** Execute directly in Stage 2. |
| `auto-browser` | Local web/SPA/docs/layout/CSP/console checks verifiable via Playwright or headless browser against a local app | Group by **target app** so each app boots once. Run in Stage 2 if `--browser`, else include in Stage 3b. |
| `decision` | Judgment-tier prohibition sign-offs, spec/design override approvals, code-review finding dispositions, release/policy choices | Present together in **one** numbered batch table in Stage 3a. |
| `manual-live` | Real external credentials/services (Stripe, OAuth, third-party APIs), physical devices/authenticators/WebAuthn, real TTY/Ctrl+C visuals, subjective copy/design review, live prod deploys | Group by **environment/app** in Stage 3b so multiple phases are tested in one session. |

Present a concise **Bulk UAT Triage Summary** showing total phases, total unresolved rows, and counts per lane (`auto-cli`, `auto-browser`, `decision`, `manual-live`).
</step>

<step name="auto_sweep">
Skip this step only if `DECISIONS_ONLY` is `true` or there are 0 `auto-cli` (and 0 `--browser`) items.

### MSD ► AUTO-VERIFYING CLI & SCRIPT CHECKS

1. Execute every `auto-cli` item directly using the repo's real commands (respecting project test/sandbox/Docker rules).
2. When `RUN_BROWSER` is `true`, group `auto-browser` items by target app, boot each app once, run all Playwright/browser assertions for that app across phases, then shut the app down cleanly.
3. For each verified item, update its `*-UAT.md` test block immediately:
   - **Pass:** set `result: pass` and record a concise `evidence:` line (command + key output or commit/tag hash).
   - **Fail:** set `result: issue`, record `reported:` + inferred `severity:` (`blocker`/`major`/`minor`/`cosmetic`), and append a gap entry under `## Gaps`.
   - **Environment-blocked** (e.g., Docker daemon unavailable or sibling repo unreachable): keep `result: [pending]` and move the item to `manual-live` with the exact blocker noted.

Update each modified `*-UAT.md`'s `Summary` counts (`passed`, `issues`, `pending`, `skipped`) and frontmatter `updated` timestamp.

If `AUTO_ONLY` is `true`, jump directly to `bulk_canonicalize`.
</step>

<step name="batch_interactive">
**3a. Single-Shot Decisions & Prohibition Sign-Offs**

If there are any `decision` items:
1. Present **all** `decision` items across all target phases in one compact numbered table:

```markdown
### Batch Decisions ({N} items across {P} phases)

| ID | Phase | Test # | Decision / Sign-Off | Default / Verifier Note |
|----|-------|--------|---------------------|-------------------------|
| D1 | 10.2 | #1 | Accept CLAUDE.md README standard over D-07 | Accept (supersedes D-07) |
| D2 | 10.1 | #6 | Confirm 14 judgment-tier prohibitions | Holds (verifier) |
```

2. Invite a single compact reply — e.g.:
   - `all defaults` / `approve all prohibitions`
   - Per-ID overrides like `D1: accept; D4: defer to Phase 42; D7: issue — fix CR-01 first`
3. Wait for the user's reply, then write every answered item into its `*-UAT.md`:
   - Approved / accepted → `result: pass` with `note:` recording the decision.
   - Deferred / waived with explicit reason → `result: skipped` with `reason:` (reminding the user if a phase has 0 `pass` rows that `canonicalize-uat` requires at least one passing UAT row).
   - Rejected / needs fix → `result: issue` with inferred severity + `## Gaps` entry.

If `DECISIONS_ONLY` is `true`, jump directly to `bulk_canonicalize`.

**3b. Grouped Live-Environment Checklists**

For remaining `manual-live` items (plus `auto-browser` items when `RUN_BROWSER` is `false`):
1. Group items by **target app / environment** (e.g., `demo SPA`, `prod / rome`, `Claude MCP client`, `local TTY`) — never by phase boilerplate.
2. Present one compact numbered table per environment (`L1`, `L2`, …) with Phase, Test #, Action, and Expected outcome.
3. Let the user respond in bulk per environment (e.g., `L1-L4: pass (verified live); L5: skip — no Stripe test keys; L6: issue — toast clips on mobile`, or `stop` to save progress and canonicalize what is already done).
4. Record all responses into their respective `*-UAT.md` files and update each file's `Summary` counts and `status` (`complete` if 0 pending/blocked remain, `partial` if some remain).
</step>

<step name="bulk_canonicalize">
### MSD ► BULK CANONICALIZATION

For every target phase touched in this run:
1. Ensure `{phase_dir}/*-UAT.md` frontmatter `status` is `complete` when `pending == 0` and `blocked == 0` (or `diagnosed` / `partial` otherwise) and `Summary` counts match the test blocks.
2. When a phase has 0 pending, 0 blocked, and 0 issues, canonicalize its `*-VERIFICATION.md` through the single CLI seam — **never** hand-edit `status: passed`:

```bash
CANON=$(msd_run query verification.canonicalize-uat "$PHASE_DIR" 2>/dev/null)
CANON_OK=$(printf '%s' "$CANON" | jq -r '.canonicalized // false' 2>/dev/null || echo "false")
CANON_REASON=$(printf '%s' "$CANON" | jq -r '.reason // empty' 2>/dev/null || echo "")
```

3. For every phase where `CANON_OK == "true"`, verify the shared completion predicate:

```bash
PHASE_COMPLETE=$(msd_run phase uat-passed "${PHASE_NUM}" --require-verification "${MSD_WS_ARGS[@]}")
```

4. If `commit_docs` is `true` and files were modified, stage only the modified `*-UAT.md` and `*-VERIFICATION.md` files (explicit paths, never `git add -A`) and commit via `msd_run query commit` (ask first if the repo has unrelated uncommitted verification edits).

Present the final scoreboard:

```markdown
### MSD ► BULK VERIFICATION SUMMARY

| Phase | Before | After | Auto-Passed | User-Passed | Issues | Remaining | Next Action |
|-------|--------|-------|-------------|-------------|--------|-----------|-------------|
| {num} | human_needed | passed | {a} | {u} | 0 | 0 | Complete ✓ |
| {num} | human_needed | human_needed | {a} | {u} | 0 | {r} | Resume remaining live items |
| {num} | human_needed | issues | {a} | {u} | {i} | {r} | `/msd:plan-phase {num} --gaps` |

**Totals:** {newly_passed} phase(s) promoted to `passed`, {still_open} still `human_needed`, {with_issues} with issues.
```
</step>

</process>

<success_criteria>
- [ ] All target `human_needed` phases harvested and missing `*-UAT.md` files seeded
- [ ] Every `auto-cli` item executed automatically without asking the human
- [ ] All `decision` / prohibition items batched into one interactive prompt
- [ ] Remaining live checks grouped by target app/environment rather than per-phase boilerplate
- [ ] Every zero-pending/zero-issue phase canonicalized via `verification.canonicalize-uat`
- [ ] Single before/after scoreboard presented with next commands for any remaining gaps
</success_criteria>
