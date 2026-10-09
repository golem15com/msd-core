#!/usr/bin/env node
'use strict';

/**
 * Deterministic latest-version check for /msd-update (#2992).
 *
 * The /msd-update workflow's check_latest_version step was previously
 * prescribed in LLM-driven prose ("run `npm view msd-core version`"). The
 * executing model could shortcut the prescription and invent queries against
 * wrong-shaped names, all of which 404 or — worse — return an unrelated
 * typosquat package.
 *
 * MSD is not published to npm: releases are git tags (`vX.Y.Z`) on the
 * repository named in package.json. This script makes that repository URL a
 * CONSTANT in code (baked by the Package Identity seam), not a free choice at
 * execution time, and reads the release tags with `git ls-remote --tags`.
 * The `latest` channel is the highest stable `vX.Y.Z` tag; the `next` channel
 * also considers prerelease tags (`vX.Y.Z-rc.N`).
 *
 * Tests assert on the typed CHECK_REASON enum and the structured result
 * record, never on console prose. See CONTRIBUTING.md "Prohibited: Raw
 * Text Matching on Test Outputs".
 */

const { execGit } = require('./lib/shell-command-projection.cjs');
const { runMain } = require('./lib/cli-exit.cjs');
const { compareSemverCore, isStableTripletSemver } = require('./lib/semver-compare.cjs');

// Sourced from the single Package Identity seam (#498), not re-typed. The seam
// bakes the values from package.json at build time, so they are code constants —
// still NOT a runtime choice for the caller (#2992) — and a repoint propagates
// from one place (#378). The drift-guard lint forbids re-introducing a literal.
const { packageName: PACKAGE_NAME, repoUrl: REPO_URL } = require('./lib/package-identity.cjs');

const CHECK_REASON = Object.freeze({
  OK: 'ok',
  FAIL_LOOKUP_FAILED: 'fail_lookup_failed',
  FAIL_NO_RELEASES: 'fail_no_releases',
});

const SEMVER_RE = /^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/;

// #815: the stable default plus the one prerelease channel. An allowlist (not
// a free string) keeps a typo from silently resolving to an empty channel.
const ALLOWED_TAGS = Object.freeze(['latest', 'next']);

// Bounded at 15s so a hung remote doesn't block /msd-update (#2993 CR).
// Exported so callers (e.g. the worker's own test harness, #4091) can derive
// their own outer timeout with real margin above this inner bound instead of
// re-hardcoding 15000 and silently drifting into a zero-margin race.
const LOOKUP_TIMEOUT_MS = 15_000;

/** The `git ls-remote` args that list the release tags of the baked repository. */
function buildLsRemoteArgs() {
  return ['ls-remote', '--tags', '--refs', `${REPO_URL}.git`];
}

/**
 * Order two semver strings, prerelease-aware: the core triplet decides first,
 * then a stable release beats any prerelease of the same core, then the
 * prerelease identifiers compare dot-wise (numeric identifiers numerically).
 */
function compareVersions(a, b) {
  const core = compareSemverCore(a, b);
  if (core !== 0) return core;
  const preA = a.includes('-') ? a.slice(a.indexOf('-') + 1).split('.') : [];
  const preB = b.includes('-') ? b.slice(b.indexOf('-') + 1).split('.') : [];
  if (preA.length === 0 && preB.length === 0) return 0;
  if (preA.length === 0) return 1; // a is the stable release of b's prerelease
  if (preB.length === 0) return -1;
  for (let i = 0; i < Math.max(preA.length, preB.length); i++) {
    if (preA[i] === undefined) return -1;
    if (preB[i] === undefined) return 1;
    const numA = /^\d+$/.test(preA[i]);
    const numB = /^\d+$/.test(preB[i]);
    if (numA && numB && Number(preA[i]) !== Number(preB[i])) return Number(preA[i]) > Number(preB[i]) ? 1 : -1;
    if (numA !== numB) return numA ? -1 : 1;
    if (preA[i] !== preB[i]) return preA[i] > preB[i] ? 1 : -1;
  }
  return 0;
}

/**
 * Pure: pick the highest release version from `git ls-remote --tags` output.
 * Ref names are untrusted data: each line is `<sha>\t<ref>`; only
 * `refs/tags/vX.Y.Z[-pre]` refs count, the leading `v` is stripped, and
 * prerelease tags are considered only on the `next` channel. Returns null
 * when no release tag exists.
 */
function pickLatestVersion(lsRemoteOutput, tag = 'latest') {
  let best = null;
  for (const line of String(lsRemoteOutput || '').split('\n')) {
    const ref = line.trim().split(/\s+/)[1] || '';
    if (!ref.startsWith('refs/tags/v')) continue;
    const version = ref.slice('refs/tags/v'.length);
    if (!SEMVER_RE.test(version)) continue;
    if (tag === 'latest' && !isStableTripletSemver(version)) continue;
    if (best === null || compareVersions(version, best) > 0) best = version;
  }
  return best;
}

/**
 * Resolve the requested channel from argv. Defaults to `latest` (no flag =>
 * no behavior change). Restricted to ALLOWED_TAGS so a typo can't silently
 * resolve to an empty/foreign channel (#815 alternative 1).
 */
function resolveTag(argv) {
  let val;
  const eq = argv.find((a) => typeof a === 'string' && a.startsWith('--tag='));
  if (eq !== undefined) {
    val = eq.slice('--tag='.length);
  } else {
    const i = argv.indexOf('--tag');
    if (i === -1) return 'latest';
    val = argv[i + 1];
  }
  if (!val || !ALLOWED_TAGS.includes(val)) {
    throw new RangeError(
      `invalid --tag '${val || ''}'; allowed: ${ALLOWED_TAGS.join(', ')}`,
    );
  }
  return val;
}

/**
 * Pure-ish: takes an injected spawn function so tests don't touch the network.
 * In production, defaults to execGit() from the shell-projection seam.
 */
function checkLatestVersion(opts = {}) {
  const tag = opts.tag || 'latest';
  if (!ALLOWED_TAGS.includes(tag)) {
    throw new RangeError(`invalid channel '${tag}'; allowed: ${ALLOWED_TAGS.join(', ')}`);
  }
  // Default path routes through the shell-projection seam (execGit owns the
  // non-interactive env and timeout default). The injection point remains
  // spawnSync-shaped for test compatibility — the adapter below translates
  // { exitCode } → { status } so the consumer logic is unchanged.
  const defaultSpawn = () => {
    const r = execGit(buildLsRemoteArgs(), { timeout: LOOKUP_TIMEOUT_MS });
    return {
      status: r.exitCode,
      stdout: r.stdout,
      stderr: r.stderr,
      signal: r.signal,
      error: r.error,
    };
  };
  const spawn = opts.spawn || defaultSpawn;

  const r = spawn();
  if (!r || r.status !== 0) {
    // Distinguish timeout (status null, signal set, stderr empty) from a
    // genuine git failure, so the operator can tell which (#2993 CR).
    let detail;
    if (r && r.signal) {
      detail = `git timed out (signal: ${r.signal})`;
    } else if (r && r.stderr) {
      detail = r.stderr.trim();
    } else {
      detail = 'git exited non-zero';
    }
    return {
      ok: false,
      reason: CHECK_REASON.FAIL_LOOKUP_FAILED,
      detail,
    };
  }
  const version = pickLatestVersion(r.stdout, tag);
  if (version === null) {
    return {
      ok: false,
      reason: CHECK_REASON.FAIL_NO_RELEASES,
      detail: `no ${tag === 'latest' ? 'stable ' : ''}vX.Y.Z release tags`,
    };
  }
  return { ok: true, version, reason: CHECK_REASON.OK };
}

function main() {
  const argv = process.argv.slice(2);
  const json = argv.includes('--json');
  let tag;
  try {
    tag = resolveTag(argv);
  } catch (e) {
    process.stderr.write(`check-latest-version: ${e.message}\n`);
    return 2;
  }
  const r = checkLatestVersion({ tag });
  if (json) {
    process.stdout.write(JSON.stringify(r) + '\n');
  } else if (r.ok) {
    process.stdout.write(r.version + '\n');
  } else {
    process.stderr.write(`check-latest-version: ${r.reason}: ${r.detail}\n`);
  }
  return r.ok ? 0 : 1;
}

if (require.main === module) runMain(main);

module.exports = { checkLatestVersion, pickLatestVersion, compareVersions, CHECK_REASON, PACKAGE_NAME, REPO_URL, ALLOWED_TAGS, LOOKUP_TIMEOUT_MS, buildLsRemoteArgs, resolveTag };
