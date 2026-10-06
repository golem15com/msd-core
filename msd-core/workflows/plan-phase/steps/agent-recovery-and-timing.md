# Agent Recovery and Stage Timing

Initialize once before the first planning agent is dispatched:

```bash
_MSD_SHIM_NAME="msd-tools.cjs"; _MSD_RUNTIME_ROOT="${RUNTIME_DIR:-$(git rev-parse --show-toplevel 2>/dev/null || pwd)}"; MSD_TOOLS="${_MSD_RUNTIME_ROOT}/msd-core/bin/${_MSD_SHIM_NAME}"; _msd_at() { for _p; do if [ -f "$_p" ]; then MSD_TOOLS="$_p"; return 0; fi; done; return 1; }; _msd_id_ok() { case "$("$1" runtime-identity --raw 2>/dev/null || true)" in '{"packageName":"@golem15/msd-core"'*'}') return 0;; *) return 1;; esac; }; _msd_homes() { _msd_at "${CLAUDE_CONFIG_DIR:-$HOME/.claude}/msd-core/bin/${_MSD_SHIM_NAME}" "${CURSOR_CONFIG_DIR:-$HOME/.cursor}/msd-core/bin/${_MSD_SHIM_NAME}" "${CODEX_HOME:-$HOME/.codex}/msd-core/bin/${_MSD_SHIM_NAME}" "${GEMINI_CONFIG_DIR:-$HOME/.gemini}/msd-core/bin/${_MSD_SHIM_NAME}" "${GROK_AGENTS_HOME:-$HOME/.agents}/msd-core/bin/${_MSD_SHIM_NAME}" "${ANTIGRAVITY_CONFIG_DIR:-$HOME/.gemini/antigravity}/msd-core/bin/${_MSD_SHIM_NAME}" "${OPENCODE_CONFIG_DIR:-${XDG_CONFIG_HOME:-$HOME/.config}/opencode}/msd-core/bin/${_MSD_SHIM_NAME}"; }; if _msd_at "${_MSD_RUNTIME_ROOT}/msd-core/bin/${_MSD_SHIM_NAME}" "${_MSD_RUNTIME_ROOT}/.claude/msd-core/bin/${_MSD_SHIM_NAME}" "${_MSD_RUNTIME_ROOT}/.codex/msd-core/bin/${_MSD_SHIM_NAME}"; then msd_run() { node "$MSD_TOOLS" "$@"; }; elif _msd_homes; then msd_run() { node "$MSD_TOOLS" "$@"; }; elif unset -f msd_run; _G="$(command -v msd_run)"; [ -n "$_G" ] && _msd_id_ok "$_G"; then MSD_TOOLS="$_G"; msd_run() { "$MSD_TOOLS" "$@"; }; else echo "ERROR: msd-tools.cjs not found at $MSD_TOOLS and no identity-proving msd_run is on PATH. Run: npx -y @golem15/msd-core@latest --claude --local" >&2; exit 1; fi; MSD_IDENTITY_STATUS=unverified; _msd_id_ok msd_run && MSD_IDENTITY_STATUS=ok; export MSD_IDENTITY_STATUS; [ "$MSD_IDENTITY_STATUS" = ok ] || echo "WARNING: \"$MSD_TOOLS\" did not prove it is @golem15/msd-core - it is either a different package or an @golem15/msd-core older than the runtime-identity verb. See docs/how-to/diagnose-a-foreign-msd-tools.md" >&2; if [ -n "${CLAUDE_ENV_FILE:-}" ] && [ -n "${MSD_TOOLS:-}" ]; then printf "export PATH='%s':\"\$PATH\"\n" "${MSD_TOOLS%/*}" >> "$CLAUDE_ENV_FILE" 2>/dev/null || true; fi
PLAN_PHASE_STARTED_AT=$(date +%s)
PLAN_PHASE_STAGE_STARTED_AT=$PLAN_PHASE_STARTED_AT
PLAN_PHASE_BASELINE_SUMMARIES=$(msd_run query find-phase "${phase_number}" | jq -r '.summary_count // 0')

msd_plan_stage_start() {
  PLAN_PHASE_STAGE="$1"
  PLAN_PHASE_STAGE_STARTED_AT=$(date +%s)
  echo "◆ Stage ${PLAN_PHASE_STAGE} started"
}

msd_plan_stage_end() {
  _now=$(date +%s)
  echo "◆ Stage ${PLAN_PHASE_STAGE:-unknown}: $((_now - PLAN_PHASE_STAGE_STARTED_AT))s (${1:-complete}); plan-phase total: $((_now - PLAN_PHASE_STARTED_AT))s"
}

msd_plan_external_execution_started() {
  _current_summaries=$(msd_run query find-phase "${phase_number}" | jq -r '.summary_count // 0')
  [ "$_current_summaries" -gt "$PLAN_PHASE_BASELINE_SUMMARIES" ]
}

msd_plan_classify_return() {
  msd_run query agent.classify-failure -- "$1"
}
```

Call `msd_plan_stage_start <planner|checker|revision>` immediately before each corresponding
Agent dispatch. Call `msd_plan_stage_end <marker|stalled|quota-exceeded|unrecognized>` exactly
once when that dispatch ends, before retrying, stopping, or moving on. This exposes elapsed time
even when an agent fails or exhausts quota.

Before every retry or revision dispatch, call `msd_plan_external_execution_started`. If it
succeeds, stop this stale planning run immediately: another session produced a new SUMMARY.md
since this run started. Report baseline/current counts and direct the user to `/msd:progress`.

For every empty, truncated, errored, or unrecognized Agent return, read the complete return body
(for a background agent, read its bound `{outputFile}`), then run:

```bash
PLAN_AGENT_FAILURE=$(msd_plan_classify_return "$AGENT_RETURN_BODY")
PLAN_AGENT_FAILURE_CLASS=$(printf '%s' "$PLAN_AGENT_FAILURE" | jq -r '.class // "unknown-failure"')
```

If the class is `quota-exceeded`, call `msd_plan_stage_end quota-exceeded`, show `sentinel` and
`retryAfterSeconds` when present, and stop cleanly. Never offer or perform an immediate retry.
Preserve PLAN.md files and tell the user to rerun `/msd:plan-phase {PHASE}` after reset; step 6
offers verification of existing plans. Non-quota failures continue to the existing fallback.
