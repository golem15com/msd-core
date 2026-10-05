Apply response_language to all user-facing prose — narration between tool calls, status updates, progress notes, and findings included; preserve code, paths, and identifiers.

<purpose>
Display the complete MSD Core command reference. Output ONLY the reference content. Do NOT add project-specific analysis, git status, next-step suggestions, or any commentary beyond the reference.
</purpose>

<reference>
# MSD Core Command Reference

**MSD Core** (Make Software Done.) creates hierarchical project plans optimized for solo agentic development with Claude Code.

## Quick Start

1. `/msd:new-project` — Initialize project (research, requirements, roadmap)
2. `/msd:plan-phase 1` — Create detailed plan for first phase
3. `/msd:execute-phase 1` — Execute the phase

Not sure where to start? `/msd:next` reads your project state and routes you to the right next action.

### Smart Entry

**`/msd:next`** — State-aware front door. Detects your situation via `msd-tools smart-entry` (no-project, paused, blocked, planning, executing, needs-verify, idle, complete, …) and shows a menu with one recommended action. Launcher only; falls back to `/msd:progress`.

Usage: `/msd:next`

## Staying Updated

```bash
npx @golem15/msd-core@latest
```

## Core Workflow

```text
/msd:new-project → /msd:plan-phase → /msd:execute-phase → repeat
```

### Project Initialization

**`/msd:new-project`** — Unified flow from idea to ready-for-planning: deep questioning, optional domain research (4 parallel researchers), requirements with v1/v2/out-of-scope scoping, roadmap with phase breakdown. Creates `.planning/`: `PROJECT.md`, `config.json`, `research/`, `REQUIREMENTS.md`, `ROADMAP.md`, `STATE.md`.

Usage: `/msd:new-project`

**`/msd:onboard [--fast] [--text]`** — Guides first-time onboarding for an existing codebase: detects brownfield state, routes through `/msd:map-codebase` → `/msd:ingest-docs` → `/msd:new-project` in safe order, idempotent.

Usage: `/msd:onboard`

**`/msd:map-codebase [--fast] [--focus <area>] [--query <term>]`** — Maps an existing codebase with parallel Explore agents into `.planning/codebase/` (stack, architecture, structure, conventions, testing, integrations, concerns). `--fast` for rapid assessment, `--query` to search the intel index.

Usage: `/msd:map-codebase`

### Phase Planning

**`/msd:discuss-phase <number> [--chain | --analyze | --power | --assumptions] [--batch[=N]]`** — Articulate your vision for a phase before planning; creates CONTEXT.md. `--chain` chained flow, `--analyze` assumption analysis, `--power` extended questions, `--assumptions` surfaces implementation assumptions non-interactively, `--batch` groups 2-5 questions per turn.

Usage: `/msd:discuss-phase 2`
Usage: `/msd:discuss-phase 2 --batch=3`

**`/msd:plan-phase <number> [--research] [--skip-research] [--research-phase <N>] [--view] [--gaps] [--skip-verify] [--skip-ui] [--prd <file>] [--ingest <path-or-glob>] [--ingest-format <auto|nygard|madr|narrative>] [--reviews] [--text] [--bounce] [--skip-bounce] [--chunked] [--tdd] [--mvp] [--granularity <coarse|standard|fine>] [--no-tracer] [--no-reversibility-gates]`** — Creates `.planning/phases/XX-phase-name/XX-YY-PLAN.md` with concrete tasks, verification criteria, and success measures (multiple plans per phase supported).

Key flags: `--research-phase <N>` runs research only and writes `RESEARCH.md` then exits (replaces the deleted `msd-research-phase`; `--research` forces refresh, `--view` prints existing without spawning). `--gaps` closes gaps from a prior plan-check. `--ingest`/`--ingest-format` pre-ingest external ADRs/PRDs/SPECs (see PRD Express Path). `--bounce`/`--skip-bounce` toggle the optional external refinement pass (`workflow.plan_bounce`). `--chunked` splits planning into short, individually-committed passes for crash resilience (`workflow.plan_chunked`), resumable. `--tdd` tests-before-code order. `--mvp` adds user story + Walking Skeleton (see `/msd:mvp-phase`). `--granularity` overrides resolved plan granularity. `--no-tracer` opts out of tracer-first ordering. `--no-reversibility-gates` suppresses the one-way-door checkpoint for unattended runs.

Usage: `/msd:plan-phase 1`
Result: Creates `.planning/phases/01-foundation/01-01-PLAN.md`

**PRD Express Path:** Pass `--prd path/to/requirements.md` to skip discuss-phase — your PRD becomes locked decisions in CONTEXT.md.

### Execution

**`/msd:execute-phase <phase-number> [--wave N] [--gaps-only] [--tdd]`** — Groups plans by wave (frontmatter), executes sequentially with parallel plans per wave via Task tool, verifies phase goal, updates REQUIREMENTS/ROADMAP/STATE. `--wave N` runs only wave N; `--gaps-only` re-runs verifier-flagged plans; `--tdd` enforces test-driven order.

Usage: `/msd:execute-phase 5`
Usage: `/msd:execute-phase 5 --wave 2`

### Smart Router

**`/msd:progress --do "<description>"`** — Routes freeform text to the best-matching MSD command; asks you to pick between top matches on ambiguity. Never does the work itself.

Usage: `/msd:progress --do "fix the login button"`

### Quick Mode

**`/msd:quick [--full] [--validate] [--discuss] [--research]`** — Small ad-hoc tasks in `.planning/quick/` (updates STATE.md, not ROADMAP.md); spawns planner+executor only by default. `--full` = discuss+research+plan-check+verify; `--validate` = plan-check + post-execution verify; `--discuss`/`--research` add one step each; flags compose.

Usage: `/msd:quick`
Result: Creates `.planning/quick/NNN-slug/PLAN.md`, `.planning/quick/NNN-slug/NNN-slug-SUMMARY.md`

---

**`/msd:quick-batch [--file <path>] [--jobs auto|N] [--validate] [--research] [--resume <batch-id>] [task list]`** — Batches several quick-shaped tasks (inline or `--file`); one coordinator plans/dispatches/merges. `--jobs` caps concurrency, `--resume` dispatches only eligible items; `--discuss`/`--full` are rejected.

Usage: `/msd:quick-batch --jobs 3 --validate`
Result: Per-item artifacts under `.planning/quick/`; batch state in `.planning/quick-batches/<batch-id>/BATCH.json`

---

**`/msd:fast [description]`** — Trivial task inline, no subagent, no planning files: typo fixes, config changes, ≤3 file edits (redirects to `/msd:quick` above that). Atomic commit, logs to STATE.md.

Usage: `/msd:fast "fix the typo in README"`

### Roadmap Management

**`/msd:phase <description>`** — Appends a new phase (next sequential number) to ROADMAP.md.

Usage: `/msd:phase "Add admin dashboard"`

**`/msd:phase --insert <after> <description>`** — Inserts a decimal phase (e.g. 7.1) between existing phases for discovered mid-milestone work.

Usage: `/msd:phase --insert 7 "Fix critical auth bug"`
Result: Creates Phase 7.1

**`/msd:phase --remove <number>`** — Deletes a future (unstarted) phase and renumbers subsequent phases; git commit preserves history.

Usage: `/msd:phase --remove 17`
Result: Phase 17 deleted, phases 18-20 become 17-19

**`/msd:phase --edit <number> [--force]`** — Edits title/description/requirements/dependencies in place; `--force` allows editing already-started phases.

### Milestone Management

**`/msd:new-milestone <name>`** — Mirrors `/msd:new-project`'s flow for brownfield (existing PROJECT.md): questioning, optional research, requirements, roadmap. `--reset-phase-numbers` restarts at Phase 1 (archives old dirs first); `--ws <name>` scopes to a workstream, skipping the shared PROJECT.md write.

Usage: `/msd:new-milestone "v2.0 Features"`

**`/msd:complete-milestone <version>`** — Archives to MILESTONES.md + milestones/ dir, tags the release, preps workspace for next version.

Usage: `/msd:complete-milestone 1.0.0`

### Progress Tracking

**`/msd:progress [--next | --forensic | --do "<description>"]`** — Progress bar, SUMMARY recap, current position, key decisions, offers to execute/create next plan, detects 100% completion.

Modes: default (report+routing) · `--next` (auto-advance; `--force` bypasses safety gates) · `--next --auto` (chains steps until milestone completion or a blocking decision) · `--next --converge` (routes planning through `/msd:plan-review-convergence`, requires `workflow.plan_review_convergence`; reviewer flags and `--max-cycles` forward) · `--forensic` (appends a 6-check integrity audit) · `--do "<text>"` (smart router, see above).

Usage: `/msd:progress`
Usage: `/msd:progress --next --auto`

### Session Management

**`/msd:resume-work`** — Reads STATE.md, shows position and recent progress, offers next actions.

Usage: `/msd:resume-work`

**`/msd:pause-work [--report]`** — Creates a `.continue-here` handoff, updates STATE.md's session-continuity section. `--report` also writes a post-session summary to `.planning/reports/`.

Usage: `/msd:pause-work`

### Debugging

**`/msd:debug [issue description] [--diagnose]`** — Adaptive-question symptom gathering, `.planning/debug/[slug].md` tracking, scientific-method investigation, survives `/clear` (resume with no args), archives resolved issues. `--diagnose` runs a one-shot pass without a persistent session.

Usage: `/msd:debug "login button doesn't work"`

### Spiking & Sketching

**`/msd:spike [idea] [--quick]`** — Decomposes into 2-5 risk-ordered Given/When/Then experiments, builds minimum code, captures VALIDATED/INVALIDATED/PARTIAL, saves to `.planning/spikes/` with MANIFEST.md. Works in any repo, no `/msd:new-project` needed. `--quick` skips decomposition.

Usage: `/msd:spike "can we stream LLM output over WebSockets?"`

**`/msd:sketch [idea] [--quick]`** — Conversational mood intake, 2-3 tabbed HTML variants per sketch, shared CSS theme system, saves to `.planning/sketches/` with MANIFEST.md. `--quick` skips mood intake.

Usage: `/msd:sketch "dashboard layout for the admin panel"`

**`/msd:spike --wrap-up`** — Curates spikes one-at-a-time (include/exclude/partial/UAT), generates a project skill under `./.claude/skills/spike-findings-[project]/`, writes `.planning/spikes/WRAP-UP-SUMMARY.md`, adds a CLAUDE.md auto-load line.

Usage: `/msd:spike --wrap-up`

**`/msd:sketch --wrap-up`** — Same curation flow for sketches, generating `./.claude/skills/sketch-findings-[project]/` with design decisions/CSS/HTML structures.

Usage: `/msd:sketch --wrap-up`

### Capturing Ideas, Notes, and Todos

**`/msd:capture [description]`** — Extracts context from conversation (or uses the given text), creates a todo in `.planning/todos/pending/`, infers area, checks duplicates, updates STATE.md count.

Usage: `/msd:capture Add auth token refresh`

**`/msd:capture --note <text>`** — Zero-friction timestamped note to `.planning/notes/` (or `~/.claude/notes/` globally). Subcommands: append (default), list, promote (note → todo). Works without a project.

Usage: `/msd:capture --note refactor the hook system`
Usage: `/msd:capture --note promote 3`

**`/msd:capture --list [area]`** — Lists pending todos (optional area filter), loads full context for the one you pick, routes to work-now/add-to-phase/brainstorm, moves it to completed/ on start.

Usage: `/msd:capture --list api`

**`/msd:capture --list-seeds [status]`** — Read-only listing of captured seeds (ID, status, scope, trigger, title); optional status filter. Enrich via `/msd:capture --seed --enrich SEED-YYMMDD-XXX`.

Usage: `/msd:capture --list-seeds dormant`

### User Acceptance Testing

**`/msd:verify-work [phase]`** — Extracts testable deliverables from SUMMARY.md, presents tests one at a time (yes/no), auto-diagnoses failures into fix plans, ready for re-execution.

Usage: `/msd:verify-work 3`

### Ship Work

**`/msd:ship [phase]`** — Pushes branch, opens a PR with a body from SUMMARY/VERIFICATION/REQUIREMENTS, optionally requests review, updates STATE.md. Requires a verified phase and authenticated `gh`.

Usage: `/msd:ship 4` or `/msd:ship 4 --draft`

---

**`/msd:review --phase N [--claude] [--codex] [--coderabbit] [--opencode] [--qwen] [--cursor] [--agy] [--all]`** — Detects available external AI CLIs, each independently reviews the phase's plans with the same structured prompt (CodeRabbit reviews the live diff, up to ~5 min), produces REVIEWS.md with consensus. Feed back via `/msd:plan-phase N --reviews`.

Usage: `/msd:review --phase 3 --all`

---

**`/msd:pr-branch [target]`** — Classifies commits (code-only/planning-only/mixed), cherry-picks code onto a clean branch so reviewers see no `.planning/` artifacts.

Usage: `/msd:pr-branch` or `/msd:pr-branch main`

---

**`/msd:capture --seed [idea]`** — Captures a forward-looking idea with WHY/WHEN-to-surface trigger conditions; auto-surfaces during `/msd:new-milestone` when triggers match.

Usage: `/msd:capture --seed "add real-time notifications when we build the events system"`

**`/msd:capture --backlog [description]`** — Adds an idea to the 999.x backlog without committing to the current milestone; promote later via `/msd:review-backlog`.

Usage: `/msd:capture --backlog "real-time notifications when events ship"`

---

**`/msd:audit-uat`** — Cross-phase audit of all outstanding UAT/verification items (pending, skipped, blocked, human_needed), cross-references the codebase for stale docs, produces a prioritized test plan. Run before a new milestone.

Usage: `/msd:audit-uat`

### Milestone Auditing

**`/msd:audit-milestone [version]`** — Reads all phase VERIFICATION.md files, checks requirements coverage, spawns an integration checker for cross-phase wiring, creates MILESTONE-AUDIT.md.

Usage: `/msd:audit-milestone`

### Configuration

**`/msd:settings`** — Interactively toggles researcher/plan-checker/verifier agents and the model profile (quality/balanced/budget/inherit); updates `.planning/config.json`.

Usage: `/msd:settings`

**`/msd:config [--profile <profile> | --advanced | --integrations]`** — `--profile` quick-switches model profile (`quality` = Opus everywhere but verification, `balanced` = Opus planning/Sonnet execution (default), `budget` = Sonnet writing/Haiku research-verification, `inherit` = current session model). `--advanced` = plan bounce, timeouts, branch templates, cross-AI execution. `--integrations` = third-party API keys, code-review CLI routing, agent-skill injection.

Usage: `/msd:config --profile budget`

**`/msd:surface [list|status|profile <name>|disable <cluster>|enable <cluster>|reset]`** — Toggles which skills are surfaced without reinstalling: `list`/`status` show enabled/disabled + token cost, `profile <name>` switches base profile (`core`/`standard`/`full`), `disable`/`enable` a cluster, `reset` returns to install-time profile.

Usage: `/msd:surface profile standard`

### Utility Commands

**`/msd:cleanup`** — Dry-run then moves completed-milestone phase dirs from `.planning/phases/` to `.planning/milestones/v{X.Y}-phases/`.

Usage: `/msd:cleanup`

**`/msd:help [--brief | --full | <topic> | --brief <topic>]`** — `--brief` = ~10-line refresher; no flag = one-page newcomer tour; `--full` = this complete reference; `<topic>` = matching section only (e.g. `/msd:help debug`); `--brief <topic>` = compact scoped lookup. Every topic output starts with a `**Topic:** \`<alias>\` → \`<heading>\` *(scope: full | compact)*` preamble. See `msd-core/workflows/help/modes/topic.md` for the alias table.

Usage: `/msd:help debug`
Usage: `/msd:help --brief debug`

**`/msd:update [--sync] [--reapply] [--next | --rc]`** — Shows installed-vs-latest, changelog since your version, breaking changes, confirms before installing. `--sync` syncs managed skills across runtime roots; `--reapply` reapplies local modifications post-update; `--next`/`--rc` installs from the `@next` RC dist-tag (ADR #660) instead of `@latest`.

Usage: `/msd:update`

## Additional Commands

Every command below is also a live `/msd-*` slash command, grouped by purpose.

### Discovery & Specification

- **`/msd:explore`** — Socratic ideation and idea routing before committing to plans.
- **`/msd:spec-phase <phase> [--auto] [--text]`** — Clarify WHAT a phase delivers with ambiguity scoring; produces SPEC.md before discuss-phase.
- **`/msd:ai-integration-phase [phase]`** — Generate an AI-SPEC.md design contract for phases building AI systems.
- **`/msd:ui-phase [phase]`** — Generate UI design contract (UI-SPEC.md) for frontend phases.
- **`/msd:import --from <filepath> | --from-gsd2`** — Ingest external plans with conflict detection, or reverse-migrate a GSD-2 project to v1 format.
- **`/msd:ingest-docs [path] [--mode new|merge] [--manifest <file>] [--resolve auto|interactive]`** — Bootstrap or merge `.planning/` from existing ADRs/PRDs/SPECs/docs.

### Planning & Execution

- **`/msd:mvp-phase <phase-number>`** — Plans a phase as a vertical MVP slice (user story + SPIDR splitting) before handoff to plan-phase; same end-state as `/msd:plan-phase --mvp` with a guided intro.
- **`/msd:ultraplan-phase [phase]`** — [BETA] Offload plan phase to Claude Code's ultraplan cloud; review in browser, import back.
- **`/msd:plan-review-convergence <phase> [--claude] [--codex] [--coderabbit] [--opencode] [--qwen] [--cursor] [--agy/--antigravity] [--ollama] [--lm-studio] [--llama-cpp] [--kimi-code] [--all] [--text] [--ws <name>] [--max-cycles N]`** — Cross-AI convergence loop: replan with review feedback until no HIGH concerns remain (cloud and local-model reviewers).
- **`/msd:autonomous [--from N] [--to N] [--only N] [--interactive] [--converge]`** — Runs all remaining phases unattended: discuss → plan → execute per phase; `--converge`/`--cross-ai` routes planning through convergence.

### Quality, Review & Verification

- **`/msd:code-review <phase> [--depth=quick|standard|deep] [--files file1,file2,...] [--fix [--all] [--auto]]`** — Reviews phase-changed source for bugs, security, quality.
- **`/msd:secure-phase [phase]`** — Retroactively verifies threat mitigations for a completed phase.
- **`/msd:validate-phase [phase]`** — Retroactively audits and fills Nyquist validation gaps.
- **`/msd:ui-review [phase]`** — Retroactive 6-pillar visual audit of implemented frontend code.
- **`/msd:eval-review [phase]`** — Audits an executed AI phase's evaluation coverage; produces EVAL-REVIEW.md.
- **`/msd:audit-fix --source <audit-uat> [--severity medium|high|all] [--max N] [--dry-run]`** — Autonomous audit-to-fix: find, classify, fix, test, commit.
- **`/msd:add-tests <phase> [additional instructions]`** — Generates tests for a completed phase from UAT criteria and implementation.

### Diagnostics & Maintenance

- **`/msd:health [--repair] [--context]`** — Diagnoses planning-directory health, optionally repairs.
- **`/msd:forensics [problem description]`** — Post-mortem investigation for failed MSD workflows.
- **`/msd:undo --last N | --phase NN | --plan NN-MM`** — Safe git revert using the phase manifest with dependency checks.
- **`/msd:docs-update [--force] [--verify-only]`** — Generates/updates docs verified against the codebase.
- **`/msd:extract-learnings <phase>`** — Extracts decisions, lessons, patterns, surprises from phase artifacts.

### Knowledge & Context

- **`/msd:graphify [build|query <term>|status|diff]`** — Builds/queries/inspects the project knowledge graph in `.planning/graphs/`.
- **`/msd:mempalace-recall`** — Recalls prior decisions/patterns/surprises from MemPalace before planning.
- **`/msd:mempalace-capture [artifact-type]`** — Files a phase artifact into MemPalace, mirrors decisions into its temporal KG.
- **`/msd:thread [list [--open|--resolved] | close <slug> | status <slug> | name | description]`** — Manages persistent context threads across sessions.
- **`/msd:profile-user [--questionnaire] [--refresh]`** — Generates a developer behavioral profile + Claude-discoverable artifacts.
- **`/msd:stats`** — Project statistics: phases, plans, requirements, git metrics, timeline.

### Workflow & Orchestration

- **`/msd:manager [--analyze-deps]`** — Interactive command center for multiple phases from one terminal; `--analyze-deps` scans dependency relationships before parallel execution.
- **`/msd:workspace [--new | --list | --remove] [name]`** — Creates/lists/removes isolated MSD workspace environments.
- **`/msd:workstreams`** — List, create, switch, status, progress, complete, and resume parallel workstreams.
- **`/msd:review-backlog`** — Reviews and promotes backlog items to the active milestone.
- **`/msd:milestone-summary [version]`** — Comprehensive project summary from milestone artifacts, for onboarding/review.

### Repository Integration

- **`/msd:inbox [--issues] [--prs] [--label] [--close-incomplete] [--repo owner/repo]`** — Triages open GitHub issues/PRs against project templates and contribution guidelines.

### Namespace Routers (model-facing meta-skills)

Six skills for two-stage hierarchical routing across 60+ skills; invoke directly to browse a category interactively:

- **`/msd-context`** — Codebase intelligence (map, graphify, docs, learnings, mempalace).
- **`/msd-ideate`** — Exploration/capture (explore, sketch, spike, spec, capture).
- **`/msd-manage`** — Configuration/workspace (workstreams, thread, update, ship, inbox).
- **`/msd-project`** — Project-lifecycle (milestones, audits, summary).
- **`/msd-quality`** — Quality gates (code review, debug, audit, security, eval, ui).
- **`/msd-workflow`** — Phase pipeline (discuss, plan, execute, verify, phase, progress).

## Files & Structure

```text
.planning/
├── PROJECT.md            # Project vision
├── ROADMAP.md            # Current phase breakdown
├── STATE.md              # Project memory & context
├── RETROSPECTIVE.md      # Living retrospective (updated per milestone)
├── config.json           # Workflow mode & gates
├── todos/                # Captured ideas and tasks (pending/, completed/)
├── spikes/               # Spike experiments — MANIFEST.md + NNN-name/ dirs
├── sketches/             # Design sketches — MANIFEST.md, themes/, NNN-name/ dirs
├── debug/                # Active debug sessions (resolved/ archive)
├── milestones/           # Archived roadmap/requirements snapshots + v{X.Y}-phases/
├── codebase/             # Codebase map (brownfield): STACK/ARCHITECTURE/STRUCTURE/
│                         # CONVENTIONS/TESTING/INTEGRATIONS/CONCERNS.md
└── phases/               # 01-foundation/01-01-PLAN.md + -SUMMARY.md, etc.
```

## Workflow Modes

Set during `/msd:new-project`, changeable anytime in `.planning/config.json`:

- **Interactive** — confirms each major decision, pauses at checkpoints, more guidance.
- **YOLO** — auto-approves most decisions, executes without confirmation, stops only for critical checkpoints.

## Planning Configuration

`.planning/config.json`:

- **`planning.commit_docs`** (default `true`) — `false` keeps planning artifacts local-only (add `.planning/` to `.gitignore`); useful for OSS/client projects wanting private planning.
- **`planning.search_gitignored`** (default `false`) — `true` adds `--no-ignore` to broad ripgrep searches when `.planning/` is gitignored.

```json
{
  "planning": {
    "commit_docs": false,
    "search_gitignored": true
  }
}
```

## Common Workflows

**New project:** `/msd:new-project` → `/clear` → `/msd:plan-phase 1` → `/clear` → `/msd:execute-phase 1`

**Resuming:** `/msd:progress`

**Urgent mid-milestone work:** `/msd:phase --insert 5 "Critical security fix"` → `/msd:plan-phase 5.1` → `/msd:execute-phase 5.1`

**Completing a milestone:** `/msd:complete-milestone 1.0.0` → `/clear` → `/msd:new-milestone`

**Capturing ideas:** `/msd:capture` (from context) · `/msd:capture --note ...` (quick note) · `/msd:capture --seed "..."` (forward-looking) · `/msd:capture --list` (review)

**Debugging:** `/msd:debug "symptom"` → (investigate, context fills) → `/clear` → `/msd:debug` (resumes)

## Getting Help

- Read `.planning/PROJECT.md` for project vision
- Read `.planning/STATE.md` for current context
- Check `.planning/ROADMAP.md` for phase status
- Run `/msd:progress` to check where you're up to
</reference>
