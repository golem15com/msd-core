/* eslint-disable @typescript-eslint/ban-ts-comment,
                  @typescript-eslint/no-require-imports,
                  @typescript-eslint/no-unsafe-assignment,
                  @typescript-eslint/no-unsafe-member-access,
                  @typescript-eslint/no-unsafe-return,
                  @typescript-eslint/no-unsafe-call,
                  @typescript-eslint/no-unsafe-argument */
// Mechanical extraction from bin/install.js; keep behavior parity before typing.
// @ts-nocheck
'use strict';
/**
 * Runtime Artifact Conversion Module.
 *
 * First slice: layout-reached command/skill artifact converters moved out of
 * bin/install.js so Runtime Artifact Layout no longer reaches through the
 * Installer Module for conversion behavior.
 */

import path from 'node:path';
import os from 'node:os';
import fs from 'node:fs';
// #2874 (ADR-58 cleanup phase): route this module's content-rewrite-pass fs
// calls through the installRuntimeArtifacts call tree's injectable seam —
// see install-fs-adapter.cts's module doc. Resolves to real `node:fs` unless
// the top-level installRuntimeArtifacts call injected a `deps.fs`. These
// walkers operate on already-staged temp directories (never the real MSD
// source tree or the real install destination directly), so routing them is
// unconditionally safe.
import installFsAdapter = require('./install-fs-adapter.cjs');
const { installFs, mkInstallTempDir } = installFsAdapter;
import commandRoster = require('./command-roster.cjs');
const { readMsdCommandNames, transformContentToHyphen } = commandRoster;
import runtimeNamePolicy = require('./runtime-name-policy.cjs');
const { getDirName } = runtimeNamePolicy;
import capabilityRegistry = require('./capability-registry.cjs');
import hostIntegration = require('./host-integration.cjs');
import { posixNormalize } from './shell-command-projection.cjs';
import frontmatterModule = require('./frontmatter.cjs');
import { escapeRegex as escapeRegExp } from './pattern.cjs';
import { scanFencedBlocks } from './markdown-sectionizer.cjs';
// #2870: install-scope.cts is a leaf-tier sibling (imports only
// runtime-homes.cjs + node builtins, never this module) — no cycle. See the
// isGlobal sites below for why the boolean projection is centralized here too.
import { isGlobalScope } from './install-scope.cjs';
// #2875 Part 2: install-effort-resolver.cjs is a leaf-tier sibling (#2071) —
// used by applyAgentFrontmatterExtensions below to read the SAME merged
// effort config the install-time Claude .md injection has always read,
// without this module reaching upward into bin/install.js (ADR-1508).
import installEffortResolver = require('./install-effort-resolver.cjs');
const { readMsdEffectiveEffortConfig, resolveInstallTimeEffort, _getMsdEffortCatalog } = installEffortResolver;

// #1383: resolve MSD's version WITHOUT a top-level
// `require('../../../package.json')`. That require ran at module load on every
// msd-tools invocation (this module sits in the msd-tools loader chain) and
// threw `Cannot find module '../../../package.json'` on runtimes whose root has
// no package.json — originally just Codex, where the installer never wrote the
// synthetic root package.json; since #2544 that is true of EVERY runtime, as
// MSD's markers moved into `hooks/` and the native plugin dir and the config
// root is no longer written at all — taking the entire CLI down before it did
// anything. And even where it used to resolve (the synthetic
// `{"type":"commonjs"}`), there is no `version` field, so the single consumer
// below already emitted `version: undefined`. Resolve lazily and defensively
// instead:
//   1. Installed trees carry <root>/msd-core/VERSION (written by the installer);
//      this module lives at <root>/msd-core/bin/lib, so VERSION is two dirs up.
//   2. The source / npm-package tree has no msd-core/VERSION but carries a real
//      package.json three dirs up — read it lazily, never at module-load time.
// A failed/invalid lookup degrades to '' (the caller omits the field) rather
// than crashing or emitting `version: undefined`. Both sources are validated
// against the same semver shape the repo's other VERSION reader enforces
// (src/update-context.cts) so a garbled VERSION file is never emitted verbatim.
// Exported for the #1383 regression (no in-module consumer remains).
const SEMVER_PREFIX = /^\d+\.\d+\.\d+/; // mirrors src/update-context.cts SEMVER_PREFIX
function resolveVersionFrom(libDir: string): string {
  try {
    const v = fs.readFileSync(path.join(libDir, '..', '..', 'VERSION'), 'utf8').trim();
    if (SEMVER_PREFIX.test(v)) return v;
  } catch { /* not an installed tree (no msd-core/VERSION) */ }
  try {
    const pkg = require(path.join(libDir, '..', '..', '..', 'package.json'));
    if (pkg && typeof pkg.version === 'string' && SEMVER_PREFIX.test(pkg.version)) return pkg.version;
  } catch { /* runtime root has no package.json (e.g. Codex) */ }
  return '';
}

/**
 * Host-specific install behaviors declared on the runtime descriptor
 * (capabilities/<runtime>/capability.json -> runtime.hostBehaviors). Mirrors
 * bin/install.js's / install-engine.cts's `_hostBehaviors` (ADR-1239 / #2086
 * / #2092). Returns {} for runtimes that declare none, so every behavior
 * branch degrades to the generic path by default. Unlike the bin/install.js
 * and install-engine.cts variants, this module already imports
 * `capabilityRegistry` statically (see NON_CLAUDE_RUNTIMES below), so this
 * reads it directly rather than re-require()-ing inside a try/catch.
 */
function _hostBehaviors(runtime: string): Record<string, unknown> {
  return (
    (capabilityRegistry &&
      capabilityRegistry.runtimes &&
      capabilityRegistry.runtimes[runtime] &&
      capabilityRegistry.runtimes[runtime].runtime &&
      capabilityRegistry.runtimes[runtime].runtime.hostBehaviors) ||
    {}
  );
}

/**
 * Public accessor for the `hostBehaviors.agentFileExtension` descriptor field
 * (ADR-1239 / #2099 / #2103). Returns the runtime's declared agent-file
 * destination-suffix rename target, or `undefined` when the runtime declares
 * none (the generic no-rename default). Exported so callers outside this
 * module (surface.cts's `_syncMsdDir`) can derive the SAME rename decision as
 * install-engine.cts's staged-copy loop from ONE descriptor read (#2103 fold).
 */
function agentFileExtensionFor(runtime: string): string | undefined {
  const ext = _hostBehaviors(runtime).agentFileExtension;
  return typeof ext === 'string' ? ext : undefined;
}


const colorNameToHex = {
  cyan: '#00FFFF',
  red: '#FF0000',
  green: '#00FF00',
  blue: '#0000FF',
  yellow: '#FFFF00',
  magenta: '#FF00FF',
  orange: '#FFA500',
  purple: '#800080',
  pink: '#FFC0CB',
  white: '#FFFFFF',
  black: '#000000',
  gray: '#808080',
  grey: '#808080',
};

// Tool name mapping from Claude Code to OpenCode
// OpenCode uses lowercase tool names; special mappings for renamed tools
const claudeToOpencodeTools = {
  AskUserQuestion: 'question',
  SlashCommand: 'skill',
  TodoWrite: 'todowrite',
  WebFetch: 'webfetch',
  WebSearch: 'websearch',  // Plugin/MCP - keep for compatibility
};

/**
 * Convert a Claude Code tool name to OpenCode format
 * - Applies special mappings (AskUserQuestion -> question, etc.)
 * - Converts to lowercase (except MCP tools which keep their format)
 */
function convertToolName(claudeTool) {
  // Check for special mapping first
  if (claudeToOpencodeTools[claudeTool]) {
    return claudeToOpencodeTools[claudeTool];
  }
  // MCP tools (mcp__*) keep their format
  if (claudeTool.startsWith('mcp__')) {
    return claudeTool;
  }
  // Default: convert to lowercase
  return claudeTool.toLowerCase();
}

/**
 * Map a skill directory name (msd-<cmd>) to the frontmatter `name:` used
 * by Claude Code as the skill identity. Emits the hyphen form (msd-<cmd>)
 * so Claude Code autocomplete shows the canonical invocation form, not the
 * deprecated colon form. See #2808.
 *
 * Historical note: this previously returned `msd:<cmd>` (colon) because
 * workflows called Skill(skill="msd:<cmd>"). Those calls have been updated
 * to use hyphen form (#2808) so the colon rewrite is no longer needed.
 *
 * Codex must NOT use this helper: its adapter invokes skills as `$msd-<cmd>`
 * (shell-var syntax) — hyphen form is already correct there.
 */
function skillFrontmatterName(skillDirName) {
  if (typeof skillDirName !== 'string') return skillDirName;
  // Return the hyphen form as-is (msd-<cmd>) — canonical since #2808.
  return skillDirName;
}

/**
 * Convert a Claude command (.md) to a Claude skill (SKILL.md).
 * Claude Code is the native format, so minimal conversion needed —
 * preserve allowed-tools as YAML multiline list, preserve argument-hint.
 * Emits `name: msd-<cmd>` (hyphen) so Skill(skill="msd-<cmd>") calls and
 * tab autocomplete use the canonical command namespace.
 */
function convertClaudeCommandToClaudeSkill(content, skillName, _runtime = null, cmdNames = null) {
  const { frontmatter, body } = extractFrontmatterAndBody(content);
  if (!frontmatter) return content;

  // #3583: rewrite any /msd:<cmd> or msd:<cmd> in the body to the canonical
  // hyphen form (msd-<cmd>) so installed SKILL.md bodies match the hyphen
  // `name:` Claude Code registers under (#2808). `cmdNames`
  // is optional and pre-computed by the caller for performance; direct test
  // calls fall back to reading the list.
  const names = cmdNames || readMsdCommandNames();
  const normalizedBody = transformContentToHyphen(body, names);

  // #4324: the description is the text the host's skill picker renders, so it
  // needs the same hyphen normalisation the body gets — otherwise a `/msd:<cmd>`
  // mention in a command description ships the retired colon form to the user.
  const description = transformContentToHyphen(
    extractFrontmatterField(frontmatter, 'description') || '', names,
  );
  const argumentHint = extractFrontmatterField(frontmatter, 'argument-hint');
  const agent = extractFrontmatterField(frontmatter, 'agent');
  // #769: preserve context: from source command files so it is emitted into
  // the installed SKILL.md frontmatter unchanged. (#3151: effort: is no longer
  // emitted into skill frontmatter — a static effort value changes
  // output_config.effort on invocation and invalidates the caller's prompt
  // cache at both scope boundaries; the reporter's owned measurement confirms
  // the mechanism. The separate agent-effort surface is tracked by #3160.)
  const context = extractFrontmatterField(frontmatter, 'context');

  // Preserve allowed-tools as YAML multiline list (Claude native format)
  const toolsMatch = frontmatter.match(/^allowed-tools:\s*\n((?:\s+-\s+.+\n?)*)/m);
  let toolsBlock = '';
  if (toolsMatch) {
    toolsBlock = 'allowed-tools:\n' + toolsMatch[1];
    // Ensure trailing newline
    if (!toolsBlock.endsWith('\n')) toolsBlock += '\n';
  }

  // Reconstruct frontmatter in Claude skill format
  const frontmatterName = skillFrontmatterName(skillName);
  let fm = `---\nname: ${frontmatterName}\ndescription: ${yamlQuote(description)}\n`;
  if (argumentHint) fm += `argument-hint: ${yamlQuote(argumentHint)}\n`;
  if (agent) fm += `agent: ${agent}\n`;
  // #769: emit context: when present so the runtime can honour it natively
  // (context: fork = isolated subagent window). Claude-specific; unknown
  // frontmatter fields are silently ignored by other runtimes (backward-compatible).
  // (#3151: effort: is intentionally NOT emitted into skill frontmatter — a
  // static effort value changes output_config.effort on invocation and
  // invalidates the caller's prompt cache at both scope boundaries.)
  if (context) fm += `context: ${context}\n`;
  if (toolsBlock) fm += toolsBlock;
  fm += '---';

  return `${fm}\n${normalizedBody}`;
}

// #2873 (4b) — spec-root reachability. Matches ONLY a line that is a real
// `@~/.claude/msd-core/workflows/<stem>.md` include: line-start `@`, exact
// spec-root shape, nothing else on the line. This is deliberately narrower
// than "any line mentioning msd-core/workflows" so prose mentions and
// `references/`/`templates/`/`@.planning/...` includes are never touched
// (rows 24/25). CRLF-safe: an optional trailing `\r` is captured and
// preserved rather than dropped.
const WORKFLOW_SPEC_ROOT_INCLUDE_RE = /^@~\/\.claude\/msd-core\/workflows\/([A-Za-z0-9._-]+)\.md[ \t]*(\r?)$/gm;

/**
 * Rewrite a static global-scope Claude skill `@`-include of the command's own
 * workflow spec into an imperative two-step resolution the agent performs at
 * runtime: prefer the project-local spec (cwd-relative), fall back to the
 * global spec, and treat "neither exists" as a visible failure rather than a
 * silent no-spec proceed.
 *
 * WHY this can't stay a static `@`-include (even a relative one): Claude Code
 * documents relative `@`-paths as resolving against the file *containing* the
 * import, which for a global skill is `~/.claude/skills/msd-<stem>/` — not
 * the project's working directory. `@./.claude/...` would therefore always
 * resolve inside the skill's own install directory, never the project, so
 * there is no static include syntax that can express "prefer local, fall
 * back to global". This function exists precisely so that resolution can be
 * performed by the agent, not the host's pre-expansion.
 *
 * Scope-free by design: this function does not know or care whether it is
 * being applied to a global or local artifact, or which runtime — that
 * judgment belongs to the caller (`skillsKind` in
 * `runtime-artifact-layout.cts`, the one site that knows install scope).
 * Applying it to a body with no workflow include is a no-op (row 26); a body
 * with two independent workflow includes has each rewritten independently
 * (row 27); an include inside a fenced code block or wrapped in inline
 * backticks is left untouched (the backtick case is already excluded by the
 * line-start anchor, since a backtick-wrapped line does not begin with `@`).
 * Idempotent: the replacement text never begins with `@` and never matches
 * `WORKFLOW_SPEC_ROOT_INCLUDE_RE`, so re-applying this function to its own
 * output is a no-op.
 *
 * Fence detection reuses `scanFencedBlocks` (markdown-sectionizer.cts) — the
 * same CommonMark-correct state machine `stripFencedCode`/`extractFencedBlock`
 * are built on — instead of a hand-rolled "any delimiter line toggles
 * open/closed" tracker. A naive toggle is wrong under CommonMark: a fence
 * opened with ``` is NOT closed by a ~~~ line (closer must share the
 * opener's delimiter character and have run length >= the opener's), so a
 * mismatched delimiter is fence CONTENT, not a boundary. #2873 review.
 */
function resolveSpecRootReference(body) {
  if (typeof body !== 'string' || body.length === 0) return body;
  if (!body.includes('@~/.claude/msd-core/workflows/')) return body;

  // Collect [start, end) character-offset ranges covered by fenced code
  // blocks so matches inside them are skipped. An unterminated trailing
  // fence covers to the end of the string (still "inside a fence").
  const lines = body.split('\n');
  const lineStartOffsets = [];
  {
    let offset = 0;
    for (const line of lines) {
      lineStartOffsets.push(offset);
      offset += line.length + 1; // +1 for the '\n' separator
    }
  }
  const fenceRanges = scanFencedBlocks(lines).map(({ openLineIdx, closeLineIdx }) => {
    const start = lineStartOffsets[openLineIdx];
    const end = closeLineIdx === -1
      ? body.length
      : lineStartOffsets[closeLineIdx] + lines[closeLineIdx].length;
    return [start, end];
  });
  const isInsideFence = (offset) => fenceRanges.some(([start, end]) => offset >= start && offset < end);

  return body.replace(WORKFLOW_SPEC_ROOT_INCLUDE_RE, (match, stem, cr, offset) => {
    if (isInsideFence(offset)) return match;
    return (
      `To load this command's workflow spec: check for ` +
      `\`.claude/msd-core/workflows/${stem}.md\` relative to the current working ` +
      `directory first (project-local); if it is not there, fall back to ` +
      `\`~/.claude/msd-core/workflows/${stem}.md\` (the global install). If ` +
      `neither file exists, stop — a workflow spec is required and none was found.` +
      cr
    );
  });
}

/** Split a `tools:` comma list without tearing a quoted scalar that contains a literal comma. */
function splitToolScalars(text: string): string[] {
  const parts: string[] = [];
  let current = '';
  let quote: string | null = null;
  for (const ch of text) {
    if (quote) {
      current += ch;
      if (ch === quote) quote = null;
    } else if (ch === '"' || ch === "'") {
      quote = ch;
      current += ch;
    } else if (ch === ',') {
      parts.push(current);
      current = '';
    } else {
      current += ch;
    }
  }
  parts.push(current);
  return parts;
}

/** Normalize one complete frontmatter tool scalar through the shared YAML parser. */
function decodeToolScalar(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const value = raw.trim();
  if (!value) return null;
  if (value.startsWith('"') || value.startsWith("'")) {
    try {
      const decoded = frontmatterModule.parseFrontmatter('---\ntool: ' + value + '\n---\n').tool;
      return typeof decoded === 'string' && decoded.trim() ? decoded.trim() : null;
    } catch {
      return null;
    }
  }
  // A bare (unquoted) scalar may carry a trailing `  # comment` (YAML requires
  // whitespace before `#` to start a comment) — every caller here passes a
  // single already-comma-split token, never the whole `tools:` line, so this
  // is safe to strip unconditionally rather than pushing the concern onto
  // each call site. Strip BEFORE the malformed-quote check below: a comment
  // may itself contain a `"`/`'` (e.g. `Bash # note: "internal"`), which is
  // not a real YAML quote delimiter and must not cause a false rejection.
  const commentIndex = value.search(/[ \t]#/);
  const stripped = commentIndex === -1 ? value : value.slice(0, commentIndex).trimEnd();
  if (!stripped) return null;
  if (stripped.endsWith('"') || stripped.endsWith("'")) return null;
  return stripped;
}

/** Append validated canonical grants without reserializing unrelated frontmatter. */
function appendAgentTools(content: string, grants: string[]): string {
  if (grants.length === 0) return content;
  const eol = content.includes('\r\n') ? '\r\n' : '\n';
  const lines = content.split(eol);
  if (lines[0] !== '---') return content;
  const frontmatterEnd = lines.indexOf('---', 1);
  if (frontmatterEnd === -1) return content;
  const toolsIndex = lines.findIndex((line, index) => index < frontmatterEnd && /^tools:[ \t]*(.*)$/.test(line));
  if (toolsIndex === -1) return content;

  const toolsMatch = /^tools:[ \t]*(.*)$/.exec(lines[toolsIndex]);
  if (!toolsMatch) return content;
  // Plain (non-leading-quote) YAML scalars have no internal quoting — a `#`
  // after whitespace is a real comment start regardless of nearby quote
  // characters (verified: real YAML truncates `Read, "x #1"` at the space
  // before `#` too), so this scan does not need to be quote-aware. The one
  // case that DOES need protection — a value that IS a leading quoted scalar
  // — is refused outright below rather than parsed past.
  const commentIndex = toolsMatch[1].search(/[ \t]#/);
  let inlineValue = commentIndex === -1 ? toolsMatch[1] : toolsMatch[1].slice(0, commentIndex);
  let inlineComment = commentIndex === -1 ? '' : toolsMatch[1].slice(commentIndex);
  // A header that is ONLY a comment (`tools: # note`) has no leading space in
  // the captured group — the outer regex's `[ \t]*` already consumed it — so
  // the `[ \t]#` scan above never fires. Reclassify as no inline value so the
  // block-list scan below runs instead of swallowing the comment as content.
  if (inlineValue.trim().startsWith('#')) {
    inlineComment = toolsMatch[1];
    inlineValue = '';
  }
  // A value that STARTS with a quote is a YAML quoted scalar occupying the
  // whole node — nothing may follow it on the same line except a comment
  // (`tools: "Bash"` is valid; `tools: "Bash", Read` is not, even before this
  // function touches it). Appending in place would corrupt otherwise-valid
  // frontmatter, so refuse rather than emit invalid YAML. A value that STARTS
  // with `[` is a YAML flow sequence (`tools: [Bash, Read]`) — its own commas
  // are node-internal, not scalar separators, and content cannot follow its
  // closing `]` on the same line either, so the same refusal applies.
  if (/^["'[]/.test(inlineValue.trim())) return content;
  const existing: string[] = [];
  let insertAt = toolsIndex + 1;
  if (inlineValue.trim()) {
    existing.push(...splitToolScalars(inlineValue).map(decodeToolScalar).filter((value): value is string => value !== null));
  } else {
    while (insertAt < frontmatterEnd) {
      const item = /^([ \t]+)-[ \t]*(\S.*)$/.exec(lines[insertAt]);
      if (!item) break;
      const decoded = decodeToolScalar(item[2]);
      if (decoded !== null) existing.push(decoded);
      insertAt += 1;
    }
  }
  const present = new Set(existing);
  const additions = grants.filter((grant) => !present.has(grant) && (present.add(grant), true));
  if (additions.length === 0) return content;

  if (inlineValue.trim()) {
    lines[toolsIndex] = `tools: ${inlineValue.trimEnd()}, ${additions.join(', ')}${inlineComment}`;
  } else {
    const firstItem = /^([ \t]+)-/.exec(lines[toolsIndex + 1]);
    const indent = firstItem ? firstItem[1] : '  ';
    lines.splice(insertAt, 0, ...additions.map((grant) => `${indent}- ${JSON.stringify(grant)}`));
  }
  return lines.join(eol);
}

/**
 * Apply Antigravity-specific content conversion — path replacement + command name conversion.
 * Path mappings depend on install mode:
 *   Global: ~/.claude/skills/ → ~/.gemini/config/skills/ (#3738),
 *          ~/.claude/ → ~/.gemini/antigravity/, ./.claude/ → ./.agents/
 *   Local:  ~/.claude/ → .agents/, ./.claude/ → ./.agents/
 * Applied to ALL Antigravity content (skills, agents, engine files).
 * @param {string} content - Source content to convert
 * @param {boolean} [isGlobal=false] - Whether this is a global install
 */
function convertClaudeToAntigravityContent(content, isGlobal = false) {
  let c = filterRuntimeNotesForTarget(content, 'antigravity');
  if (isGlobal) {
    // #3738: global skills install under ~/.gemini/config/skills (the dir AGY
    // scans for global discovery), so skills-path references must divert there
    // — BEFORE the configHome rewrite below, which is correct for msd-core
    // runtime-file references (settings, workflows, VERSION) but wrong for the
    // skills dir itself.
    c = c.replace(/\$HOME\/\.claude\/skills\//g, '$HOME/.gemini/config/skills/');
    c = c.replace(/~\/\.claude\/skills\//g, '~/.gemini/config/skills/');
    // Bare skills form (no trailing slash) — must also precede the generic
    // slash rule, which would otherwise divert it to the retired configHome
    // path ($HOME/.gemini/antigravity/skills).
    c = c.replace(/\$HOME\/\.claude\/skills\b/g, '$HOME/.gemini/config/skills');
    c = c.replace(/~\/\.claude\/skills\b/g, '~/.gemini/config/skills');
    c = c.replace(/\$HOME\/\.claude\//g, '$HOME/.gemini/antigravity/');
    c = c.replace(/~\/\.claude\//g, '~/.gemini/antigravity/');
    // Bare form (no trailing slash) — must come after slash form to avoid double-replace
    c = c.replace(/\$HOME\/\.claude\b/g, '$HOME/.gemini/antigravity');
    c = c.replace(/~\/\.claude\b/g, '~/.gemini/antigravity');
  } else {
    c = c.replace(/\$HOME\/\.claude\//g, '.agents/');
    c = c.replace(/~\/\.claude\//g, '.agents/');
    // Bare form (no trailing slash) — must come after slash form to avoid double-replace
    c = c.replace(/\$HOME\/\.claude\b/g, '.agents');
    c = c.replace(/~\/\.claude\b/g, '.agents');
  }
  c = c.replace(/\.\/\.claude\//g, './.agents/');
  c = c.replace(/\.claude\//g, '.agents/');
  // Command name conversion (all msd: references → msd-)
  c = c.replace(/msd:/g, 'msd-');
  // Runtime-neutral agent name replacement (#766)
  c = neutralizeAgentReferences(c, 'GEMINI.md');
  return c;
}

/**
 * Convert a Claude command (.md) to an Antigravity skill (SKILL.md).
 * Transforms frontmatter to minimal name + description only.
 * Body passes through with path/command conversions applied.
 */
// isGlobal is the 5th positional arg (3rd/4th are runtime/cmdNames passed by the skills wrapper). See runtime-artifact-layout skillsKind.
function convertClaudeCommandToAntigravitySkill(content, skillName, _runtime = null, _cmdNames = null, isGlobal = false) {
  const converted = convertClaudeToAntigravityContent(content, isGlobal);
  const { frontmatter, body } = extractFrontmatterAndBody(converted);
  if (!frontmatter) return converted;

  const name = skillName || extractFrontmatterField(frontmatter, 'name') || 'unknown';
  const description = extractFrontmatterField(frontmatter, 'description') || '';

  // #2876: quote description so YAML flow indicators in the source
  // (e.g. `[BETA] …`) don't break downstream frontmatter parsers.
  const fm = `---\nname: ${name}\ndescription: ${yamlQuote(description)}\n---`;
  return `${fm}\n${body}`;
}

function toSingleLine(value) {
  return value.replace(/\s+/g, ' ').trim();
}

function yamlQuote(value) {
  return JSON.stringify(value);
}

function yamlIdentifier(value) {
  const text = String(value).trim();
  if (/^[A-Za-z0-9][A-Za-z0-9-]*$/.test(text)) {
    return text;
  }
  return yamlQuote(text);
}

function extractFrontmatterAndBody(content) {
  if (!content.startsWith('---')) {
    return { frontmatter: null, body: content };
  }

  const endIndex = content.indexOf('---', 3);
  if (endIndex === -1) {
    return { frontmatter: null, body: content };
  }

  return {
    frontmatter: content.substring(3, endIndex).trim(),
    body: content.substring(endIndex + 3),
  };
}

function extractFrontmatterField(frontmatter, fieldName) {
  const regex = new RegExp(`^${fieldName}:\\s*(.+)$`, 'm');
  const match = frontmatter.match(regex);
  if (!match) return null;
  return match[1].trim().replace(/^['"]|['"]$/g, '');
}

function convertSlashCommandsToCursorSkillMentions(content) {
  // Keep leading "/" for slash commands; only normalize msd: -> msd-.
  // This preserves rendered "next step" commands like "/msd-execute-phase 17".
  return content.replace(/msd:/gi, 'msd-');
}

function convertClaudeToCursorMarkdown(content) {
  let converted = convertSlashCommandsToCursorSkillMentions(filterRuntimeNotesForTarget(content, 'cursor'));
  // Replace tool name references in body text
  converted = converted.replace(/\bBash\(/g, 'Shell(');
  converted = converted.replace(/\bEdit\(/g, 'StrReplace(');
  converted = converted.replace(/\bAskUserQuestion\b/g, 'conversational prompting');
  // Replace subagent_type from Claude to Cursor format
  converted = converted.replace(/subagent_type="general-purpose"/g, 'subagent_type="generalPurpose"');
  converted = converted.replace(/\$ARGUMENTS\b/g, '{{MSD_ARGS}}');
  // Replace project-level Claude conventions with Cursor equivalents
  converted = converted.replace(/`\.\/CLAUDE\.md`/g, '`.cursor/rules/`');
  converted = converted.replace(/\.\/CLAUDE\.md/g, '.cursor/rules/');
  converted = converted.replace(/`CLAUDE\.md`/g, '`.cursor/rules/`');
  converted = converted.replace(/\bCLAUDE\.md\b/g, '.cursor/rules/');
  converted = converted.replace(/\.claude\/skills\//g, '.cursor/skills/');
  // Remove Claude Code-specific bug workarounds before brand replacement
  converted = converted.replace(/\*\*Known Claude Code bug \(classifyHandoffIfNeeded\):\*\*[^\n]*\n/g, '');
  converted = converted.replace(/- \*\*classifyHandoffIfNeeded false failure:\*\*[^\n]*\n/g, '');
  // Replace "Claude Code" brand references with "Cursor" — #2284(b): skips
  // <runtime_compatibility> comparison-table content (protected region).
  converted = applyClaudeCodeBrandSwap(converted, 'Cursor');
  return converted;
}

function getCursorSkillAdapterHeader(skillName) {
  return `<cursor_skill_adapter>
## A. Skill Invocation
- This skill is invoked when the user mentions \`${skillName}\` or describes a task matching this skill.
- Treat all user text after the skill mention as \`{{MSD_ARGS}}\`.
- If no arguments are present, treat \`{{MSD_ARGS}}\` as empty.

## B. User Prompting
When the workflow needs user input, prompt the user conversationally:
- Present options as a numbered list in your response text
- Ask the user to reply with their choice
- For multi-select, ask for comma-separated numbers

## C. Tool Usage
Use these Cursor tools when executing MSD workflows:
- \`Shell\` for running commands (terminal operations)
- \`StrReplace\` for editing existing files
- \`Read\`, \`Write\`, \`Glob\`, \`Grep\`, \`Task\`, \`WebSearch\`, \`WebFetch\`, \`TodoWrite\` as needed

## D. Subagent Spawning
When the workflow needs to spawn a subagent:
- Use \`Task(subagent_type="generalPurpose", ...)\`
- The \`model\` parameter maps to Cursor's model options (e.g., "fast")
</cursor_skill_adapter>`;
}

function convertClaudeCommandToCursorSkill(content, skillName) {
  const converted = convertClaudeToCursorMarkdown(content);
  const { frontmatter, body } = extractFrontmatterAndBody(converted);
  let description = `Run MSD workflow ${skillName}.`;
  if (frontmatter) {
    const maybeDescription = extractFrontmatterField(frontmatter, 'description');
    if (maybeDescription) {
      description = maybeDescription;
    }
  }
  description = toSingleLine(description);
  const shortDescription = description.length > 180 ? `${description.slice(0, 177)}...` : description;
  const adapter = getCursorSkillAdapterHeader(skillName);

  // Cursor skills are both slash-invocable and model-invocable. Do not emit the
  // unsupported `user-invocable` field: it is ignored by Cursor and previously
  // hid the real cause of duplicate entries, the parallel commands/ surface
  // retired in #2644.
  return `---\nname: ${yamlIdentifier(skillName)}\ndescription: ${yamlQuote(shortDescription)}\n---\n\n${adapter}\n\n${body.trimStart()}`;
}

// #2931 / #2284(b): brand-swap helper that skips `<runtime_compatibility>`
// comparison-table content. Split `content` on the protected-block regex,
// brand-swap only the gap text between (and around) matches, then rejoin
// gap+block alternately — no placeholder/sentinel token involved.
const RUNTIME_COMPATIBILITY_BLOCK_RE = /<runtime_compatibility>[\s\S]*?<\/runtime_compatibility>/g;
function applyClaudeCodeBrandSwap(content, brandName) {
  if (!brandName) return content;
  let result = '';
  let lastIndex = 0;
  RUNTIME_COMPATIBILITY_BLOCK_RE.lastIndex = 0; // reset shared global-regex state before each use
  let m;
  while ((m = RUNTIME_COMPATIBILITY_BLOCK_RE.exec(content))) {
    const gap = content.slice(lastIndex, m.index);
    result += gap.replace(/\bClaude Code\b/g, brandName);
    result += m[0]; // protected block, verbatim — never brand-swapped
    lastIndex = m.index + m[0].length;
  }
  result += content.slice(lastIndex).replace(/\bClaude Code\b/g, brandName);
  return result;
}

function convertSlashCommandsToCodexSkillMentions(content) {
  // Colon-style /msd: never appears as a filesystem path segment, so no boundary guard is needed (unlike the hyphen-style below).
  let converted = content.replace(/\/msd:([a-z0-9-]+)/gi, (_, commandName) => {
    return `$msd-${String(commandName).toLowerCase()}`;
  });
  // Convert hyphen-style command references (workflow output) to Codex $ prefix.
  // A real /msd-<cmd> MENTION is defined positively by two boundaries, so any
  // in-path occurrence is excluded by construction (no denylist of preceding
  // chars to maintain — see #712, supersedes the #637/#704 lookbehind treadmill):
  //   1. Left boundary: opens at start-of-string, whitespace, or an inline-prose
  //      delimiter (backtick/quote/paren/bracket) — e.g. `/msd-execute-phase`.
  //   2. Right boundary: the command token is NOT followed by a path separator
  //      `/` (a path continues: `/msd-core/bin/...`; a command does not). The
  //      `(?![a-z0-9/-])` also blocks regex backtracking to a shorter command.
  // This converts backtick-wrapped MENTIONS (`/msd-foo`) while leaving backtick-
  // wrapped PATHS (`/msd-core/workflows/update.md`) untouched (#712).
  converted = converted.replace(/(?<=^|[\s`"'([])\/msd-([a-z0-9-]+)(?![a-z0-9/-])/gi, (_, commandName) => {
    return `$msd-${String(commandName).toLowerCase()}`;
  });
  return converted;
}

const CODEX_MSD_TOOLS_INVOCATION = 'node "$HOME/.codex/msd-core/bin/msd-tools.cjs"';

function rewriteBareMsdToolsCommandsForCodex(content) {
  return content
    .replace(/(^[ \t]*)msd-tools(?=\s)/gm, `$1${CODEX_MSD_TOOLS_INVOCATION}`)
    .replace(/(\$\(\s*)msd-tools(?=\s)/g, `$1${CODEX_MSD_TOOLS_INVOCATION}`)
    .replace(/(`\s*)msd-tools(?=\s)/g, `$1${CODEX_MSD_TOOLS_INVOCATION}`)
    .replace(/((?:&&|\|\||[;|])\s*)msd-tools(?=\s)/g, `$1${CODEX_MSD_TOOLS_INVOCATION}`);
}

function convertClaudeToCodexMarkdown(content) {
  let converted = convertSlashCommandsToCodexSkillMentions(filterRuntimeNotesForTarget(content, 'codex'));
  converted = converted.replace(/\$ARGUMENTS\b/g, '{{MSD_ARGS}}');
  // Remove /clear references — Codex has no equivalent command
  // Handle backtick-wrapped: `\/clear` then: → (removed)
  converted = converted.replace(/`\/clear`\s*,?\s*then:?\s*\n?/gi, '');
  // Handle bare: /clear then: → (removed)
  converted = converted.replace(/\/clear\s*,?\s*then:?\s*\n?/gi, '');
  // Handle standalone /clear on its own line
  converted = converted.replace(/^\s*`?\/clear`?\s*$/gm, '');
  // Path replacement: .claude → .codex (#1430)
  converted = converted.replace(/\$HOME\/\.claude\//g, '$HOME/.codex/');
  converted = converted.replace(/~\/\.claude\//g, '~/.codex/');
  converted = converted.replace(/\.\/\.claude\//g, './.codex/');
  // Bare ~/.claude without trailing slash (e.g. configDir = ~/.claude)
  converted = converted.replace(/\$HOME\/\.claude\b/g, '$HOME/.codex');
  converted = converted.replace(/~\/\.claude\b/g, '~/.codex');
  // Bare/project-relative .claude/... references (#2639). Covers strings like
  // "check `.claude/skills/`" where there is no ~/, $HOME/, or ./ anchor.
  // Negative lookbehind prevents double-replacing already-anchored forms and
  // avoids matching inside URLs or other slash-prefixed paths.
  converted = converted.replace(/(?<![A-Za-z0-9_\-./~$])\.claude\//g, '.codex/');
  // `.claudeignore` → `.codexignore` (#2639). Codex honors its own ignore
  // file; leaving the Claude-specific name is misleading in agent prompts.
  converted = converted.replace(/\.claudeignore\b/g, '.codexignore');
  // Codex installs the tools shim under ~/.codex but does not guarantee a
  // bare `msd-tools` binary on PATH. Keep resolver probes such as
  // `command -v msd-tools` intact; rewrite only command invocations.
  converted = rewriteBareMsdToolsCommandsForCodex(converted);
  // Runtime-neutral agent name replacement (#766)
  converted = neutralizeAgentReferences(converted, 'AGENTS.md');
  return converted;
}

function getCodexSkillAdapterHeader(skillName) {
  const invocation = `$${skillName}`;
  return `<codex_skill_adapter>
## A. Skill Invocation
- This skill is invoked by mentioning \`${invocation}\`.
- Treat all user text after \`${invocation}\` as \`{{MSD_ARGS}}\`.
- If no arguments are present, treat \`{{MSD_ARGS}}\` as empty.

## B. AskUserQuestion → request_user_input Mapping
MSD workflows use \`AskUserQuestion\` (Claude Code syntax). Translate to Codex \`request_user_input\`:

Parameter mapping:
- \`header\` → \`header\`
- \`question\` → \`question\`
- Options formatted as \`"Label" — description\` → \`{label: "Label", description: "description"}\`
- Generate \`id\` from header: lowercase, replace spaces with underscores

Batched calls:
- \`AskUserQuestion([q1, q2])\` → single \`request_user_input\` with multiple entries in \`questions[]\`

Multi-select workaround:
- Codex has no \`multiSelect\`. Use sequential single-selects, or present a numbered freeform list asking the user to enter comma-separated numbers.

Execute mode fallback:
- When \`request_user_input\` is rejected or unavailable, activate TEXT_MODE: append \`--text\` to \`{{MSD_ARGS}}\` so the workflow's built-in text-mode branching takes over. Present every \`AskUserQuestion\` call as a plain-text numbered list, then stop and wait for the user's reply. Do NOT pick a default and continue (#3018 / #3808).
- You may only proceed without a user answer when one of these is true:
  (a) the invocation included an explicit non-interactive flag (\`--auto\` or \`--all\`),
  (b) the user has explicitly approved a specific default for this question, or
  (c) the workflow's documented contract says defaults are safe (e.g. autonomous lifecycle paths).
- Do NOT write workflow artifacts (CONTEXT.md, DISCUSSION-LOG.md, PLAN.md, checkpoint files) until the user has answered the plain-text questions or one of (a)-(c) above applies. Surfacing the questions and waiting is the correct response — silently defaulting and writing artifacts is the #3018 failure mode.

## C. Task() → spawn_agent Mapping
MSD workflows use \`Task(...)\` (Claude Code syntax). Translate to Codex collaboration tools:

**Schema detection (required first step):** Before spawning, inspect the \`spawn_agent\`
tool's visible parameter schema (via \`tool_search\` or the tool list). Use the presence
of \`agent_type\` only to choose typed dispatch versus the generic-agent workaround.
Detect optional fields independently: \`model\`, \`reasoning_effort\`, \`task_name\`,
\`fork_turns\`, and \`fork_context\` may be added or removed without \`agent_type\` changing.
Never infer one field from a schema/version label or from the presence of another field.

- **agent_type-capable schema:** \`spawn_agent\` advertises \`agent_type\` — typed MSD agent dispatch is available.
- **Generic schema:** \`spawn_agent\` does not advertise \`agent_type\` — typed MSD agent dispatch is unavailable in this session, even if other optional fields are present.

Typed mapping (agent_type-capable schema only):
- \`Task(subagent_type="X", prompt="Y")\` → \`spawn_agent(agent_type="X", message="Y")\`
- \`Agent(subagent_type="X", prompt="Y")\` → \`spawn_agent(agent_type="X", message="Y")\`
- \`Task(model="{resolved_model}")\` → pass \`model="{resolved_model}"\` when the
  visible \`spawn_agent\` schema advertises \`model\` and the resolved value is explicit.
  This is how \`model_profile\` tier routing, including \`adaptive\`, reaches the child agent.
  Omit \`model\` only when the schema does not advertise \`model\`, or when the value is
  missing, empty, or \`"inherit"\`; omission deliberately inherits the session/static agent
  configuration. Explicit \`model_overrides\` may also be embedded in agent \`.toml\` files,
  but ordinary profile-resolved models are not, so a TOML file is not a reason to discard
  an available inline value.
- Before each typed spawn, obtain the paired effort for its role with
  \`msd_run query resolve-model <subagent_type> --pick effort\` when the workflow has not
  already exposed it. The resolver's unified \`effort\` field maps to the Codex spawn argument
  \`reasoning_effort\`; do not look for a resolver field named \`reasoning_effort\`.
  Pass it when the visible \`spawn_agent\` schema advertises \`reasoning_effort\`. Omit the
  field when it is not advertised, or when the value is missing, empty, \`"inherit"\`, or
  unsupported; do not invent one-off effort literals in workflow prose.
- \`fork_context: false\` by default — MSD agents load their own context via \`<required_reading>\` blocks
- \`task_name\` — when advertised, provide a descriptive name for each spawned task
- \`fork_turns\` — when advertised, controls turn-forking depth; coexists with \`fork_context\` (not a replacement)
- \`Task(isolation="worktree")\` / \`Agent(isolation="worktree")\` → no direct \`spawn_agent\` mapping,
  but Codex declares \`dispatch.isolation: orchestrator-worktree\` (#2584). Codex
  \`spawn_agent\` still does not create or bind a git worktree; instead MSD itself
  creates the worktree and process-spawns the executor into it with
  \`codex exec --cd <dir>\`, performing every git operation on the executor's behalf
  (its \`workspace-write\` sandbox makes \`.git\` read-only). Workflows must therefore
  never fabricate a manual worktree protocol — route through the negotiated
  isolation adapter, which still fails closed for hosts declaring \`none\` (#3360).

Generic-agent workaround (multi_agent_v1 schema — NO agent_type field):
When only the generic \`multi_agent_v1\` schema is available, typed MSD agent dispatch
(\`msd-planner\`, \`msd-executor\`, etc.) is NOT possible. This is a known Codex limitation
(openai/codex#15250). **This workaround is NOT equivalent to typed msd-planner/msd-executor
execution** — MSD agents carry project-aware prompts, audit logging, and workflow context
that a generic subagent lacks. Use the following fallback:
1. Resolve your active Codex config root — the directory that contains your \`config.toml\`.
   This directory is determined in priority order: \`$CODEX_HOME\` (if set), the path given
   by \`--config-dir\` (if passed on invocation), a local \`.codex\` directory in the current
   project (if \`--local\` was used), or the default global config directory. Read
   \`agents/<agent-name>.toml\` relative to that config root to extract the agent's system
   instructions.
2. Inject those instructions as a role-preamble into a generic \`spawn_agent(message=...)\` call.
3. Label results and logs clearly as "generic-agent workaround" so the orchestrator and user
   know full typed-agent guarantees are not in effect.
4. Where typed dispatch is mandatory for correctness (e.g. worktree isolation), fail closed
   and report the schema limitation rather than silently degrading.

Spawn restriction:
- Codex restricts \`spawn_agent\` to cases where the user has explicitly
  requested sub-agents. When automatic spawning is not permitted, do the
  work inline in the current agent rather than attempting to force a spawn.
- In some Codex sessions, multi-agent tooling can be deferred. If \`spawn_agent\`
  is not currently visible, discover tools first via \`tool_search\` before
  defaulting to inline execution.

Parallel fan-out:
- Spawn multiple agents → collect agent IDs → \`collaboration.wait_agent(timeout_ms=...)\` for each to complete
- Do NOT use \`functions.wait(cell_id=...)\` — that is an unrelated exec-cell tool, not the collaboration wait

Result parsing:
- Look for structured markers in agent output: \`CHECKPOINT\`, \`PLAN COMPLETE\`, \`SUMMARY\`, etc.
- \`close_agent(id)\` after collecting results — but only if \`close_agent\` is visible in the current
  tool schema (check via \`tool_search\` first, same schema-detection gate as \`spawn_agent\` above)
</codex_skill_adapter>`;
}

function convertClaudeCommandToCodexSkill(content, skillName) {
  const converted = convertClaudeToCodexMarkdown(content);
  const { frontmatter, body } = extractFrontmatterAndBody(converted);
  let description = `Run MSD workflow ${skillName}.`;
  if (frontmatter) {
    const maybeDescription = extractFrontmatterField(frontmatter, 'description');
    if (maybeDescription) {
      description = maybeDescription;
    }
  }
  description = toSingleLine(description);
  const shortDescription = description.length > 180 ? `${description.slice(0, 177)}...` : description;
  const adapter = getCodexSkillAdapterHeader(skillName);

  return `---\nname: ${yamlQuote(skillName)}\ndescription: ${yamlQuote(description)}\nmetadata:\n  short-description: ${yamlQuote(shortDescription)}\n---\n\n${adapter}\n\n${body.trimStart()}`;
}

function neutralizeAgentReferences(content, instructionFile) {
  let c = content;
  // Replace standalone "Claude" (the agent) but preserve product/model names.
  // Negative lookahead avoids: Claude Code, Claude Opus/Sonnet/Haiku, Claude native, Claude-based
  c = c.replace(/\bClaude(?! Code| Opus| Sonnet| Haiku| native| based|-)\b(?!\.md)/g, 'the agent');
  // Replace CLAUDE.md with runtime-appropriate instruction file
  if (instructionFile) {
    c = c.replace(/CLAUDE\.md/g, instructionFile);
  }
  // Remove instructions that conflict with AGENTS.md-based runtimes
  c = c.replace(/Do NOT load full `AGENTS\.md` files[^\n]*/g, '');
  return c;
}

/**
 * Render one frontmatter `key: value` line whose value came from user config.
 *
 * #3706: both `model:` and `variant:` interpolate a value read from
 * `.planning/config.json` / `~/.msd/defaults.json`. Raw interpolation lets a value
 * containing a newline inject additional TOP-LEVEL frontmatter keys into the
 * generated agent file — proven by execution during the #3705 security review
 * (`"sonnet\ntools: [\"*\"]\npermission: bypass"` produced two extra keys).
 *
 * That sink predates #3706, but this change adds a SECOND write to it, so it is
 * closed here rather than doubled. Both the decision and the escaping live in
 * frontmatter.cts so there is exactly one set of YAML scalar rules; a value that
 * round-trips bare is still emitted bare, so generated files do not churn.
 */
function frontmatterScalar(key: string, value: string): string {
  return frontmatterModule.agentScalarNeedsDoubleQuoting(value)
    ? `${key} "${frontmatterModule.escapeDoubleQuotedScalar(value)}"`
    : `${key} ${value}`;
}

// Bold `**<Runtime>:**` section headings inside a `<runtime_note>` that are
// scoped to one runtime. Empty today — every runtime that declared one has
// been retired — but the filter below still honours the map so a future
// runtime-scoped heading can be added without touching the parser.
const RUNTIME_NOTE_AUDIENCE_BY_HEADING = new Map<string, string>([]);

function filterRuntimeNotesForTarget(content: string, targetRuntime: string): string {
  return content.replace(/<runtime_note(?:\s+runtime=["']([^"']+)["'])?>([\s\S]*?)<\/runtime_note>/g,
    (whole, declaredAudience: string | undefined, inner: string) => {
    if (declaredAudience && declaredAudience.toLowerCase() !== targetRuntime) return '';
    const remaining = inner.replace(
      /(?:^|\n)[ \t]*\*\*([^*\n]+):\*\*[^\n]*(?:\n(?![ \t]*\n)[^\n]*)*/g,
      (section, heading: string) => {
        const audience = RUNTIME_NOTE_AUDIENCE_BY_HEADING.get(heading.trim().toLowerCase());
        return audience && audience !== targetRuntime ? '' : section;
      },
    );
    const body = remaining.trim();
    return body ? `<runtime_note>\n${body}\n</runtime_note>` : '';
  });
}

function convertClaudeToOpencodeFrontmatter(content, { isAgent = false, modelOverride = null, variant = null } = {}) {
  // Replace tool name references in content (applies to all files)
  let convertedContent = filterRuntimeNotesForTarget(content, 'opencode');
  convertedContent = convertedContent.replace(/\bAskUserQuestion\b/g, 'question');
  convertedContent = convertedContent.replace(/\bSlashCommand\b/g, 'skill');
  convertedContent = convertedContent.replace(/\bTodoWrite\b/g, 'todowrite');
  // Replace /msd-command colon variant with /msd-command for opencode (flat command structure)
  convertedContent = convertedContent.replace(/\/msd:/g, '/msd-');
  // Replace ~/.claude and $HOME/.claude with OpenCode's config location
  convertedContent = convertedContent.replace(/~\/\.claude\b/g, '~/.config/opencode');
  convertedContent = convertedContent.replace(/\$HOME\/\.claude\b/g, '$HOME/.config/opencode');
  // Replace general-purpose subagent type with OpenCode's equivalent "general"
  convertedContent = convertedContent.replace(/subagent_type="general-purpose"/g, 'subagent_type="general"');
  // Runtime-neutral agent name replacement (#766)
  convertedContent = neutralizeAgentReferences(convertedContent, 'AGENTS.md');

  // Check if content has frontmatter
  if (!convertedContent.startsWith('---')) {
    return convertedContent;
  }

  // Find the end of frontmatter
  const endIndex = convertedContent.indexOf('---', 3);
  if (endIndex === -1) {
    return convertedContent;
  }

  const frontmatter = convertedContent.substring(3, endIndex).trim();
  const body = convertedContent.substring(endIndex + 3);

  // Parse frontmatter line by line (simple YAML parsing)
  const lines = frontmatter.split('\n');
  const newLines = [];
  let inAllowedTools = false;
  let inSkippedArray = false;
  const allowedTools = [];

  for (const line of lines) {
    const trimmed = line.trim();

    // For agents: skip commented-out lines (e.g. hooks blocks)
    if (isAgent && trimmed.startsWith('#')) {
      continue;
    }

    // Detect start of allowed-tools array
    if (trimmed.startsWith('allowed-tools:')) {
      inAllowedTools = true;
      continue;
    }

    // Detect inline tools: field (comma-separated string)
    if (trimmed.startsWith('tools:')) {
      if (isAgent) {
        // Agents: strip tools entirely (not supported in OpenCode agent frontmatter)
        inSkippedArray = true;
        continue;
      }
      const toolsValue = trimmed.substring(6).trim();
      if (toolsValue) {
        // Parse comma-separated tools
        const tools = toolsValue.split(',').map(t => t.trim()).filter(t => t);
        allowedTools.push(...tools);
      }
      continue;
    }

    // For agents: strip skills:, color:, memory:, maxTurns:, permissionMode:, disallowedTools:
    if (isAgent && /^(skills|color|memory|maxTurns|permissionMode|disallowedTools):/.test(trimmed)) {
      inSkippedArray = true;
      continue;
    }

    // Skip continuation lines of a stripped array/object field
    if (inSkippedArray) {
      if (trimmed.startsWith('- ') || trimmed.startsWith('#') || /^\s/.test(line)) {
        continue;
      }
      inSkippedArray = false;
    }

    // For commands: remove name: field (opencode uses filename for command name)
    // For agents: keep name: (required by OpenCode agents)
    if (!isAgent && trimmed.startsWith('name:')) {
      continue;
    }

    // Strip model: field — OpenCode doesn't support Claude Code model aliases
    // like 'haiku', 'sonnet', 'opus', or 'inherit'. Omitting lets OpenCode use
    // its configured default model. See #1156.
    if (trimmed.startsWith('model:')) {
      continue;
    }

    // Convert color names to hex for opencode (commands only; agents strip color above)
    if (trimmed.startsWith('color:')) {
      const colorValue = trimmed.substring(6).trim().toLowerCase();
      const hexColor = colorNameToHex[colorValue];
      if (hexColor) {
        newLines.push(`color: "${hexColor}"`);
      } else if (colorValue.startsWith('#')) {
        // Validate hex color format (#RGB or #RRGGBB)
        if (/^#[0-9a-f]{3}$|^#[0-9a-f]{6}$/i.test(colorValue)) {
          // Already hex and valid, keep as is
          newLines.push(line);
        }
        // Skip invalid hex colors
      }
      // Skip unknown color names
      continue;
    }

    // Collect allowed-tools items
    if (inAllowedTools) {
      if (trimmed.startsWith('- ')) {
        allowedTools.push(trimmed.substring(2).trim());
        continue;
      } else if (trimmed && !trimmed.startsWith('-')) {
        // End of array, new field started
        inAllowedTools = false;
      }
    }

    // Keep other fields
    if (!inAllowedTools) {
      newLines.push(line);
    }
  }

  // For agents: add required OpenCode agent fields
  // Note: Do NOT add 'model: inherit' — OpenCode does not recognize the 'inherit'
  // keyword and throws ProviderModelNotFoundError. Omitting model: lets OpenCode
  // use its default model for subagents. See #1156.
  if (isAgent) {
    newLines.push('mode: subagent');
    // Embed model override from ~/.msd/defaults.json so model_overrides is
    // respected on OpenCode (which uses static agent frontmatter, not inline
    // Task() model parameters). See #2256.
    if (modelOverride) {
      newLines.push(frontmatterScalar('model:', modelOverride));
    }
    // #3706: deliver the RESOLVED reasoning effort to the spawned subagent.
    // `query resolve-model` reported an effort that never reached OpenCode, so
    // every subagent ran at whatever opencode.jsonc defaults the model to — for
    // a custom provider commonly the most expensive setting.
    //
    // Omitted entirely when absent, per #1156's rule for `model: inherit`:
    // never an empty or sentinel value, let the runtime use its own default.
    if (variant) {
      newLines.push(frontmatterScalar('variant:', variant));
    }
  }

  // For commands: add tools object if we had allowed-tools or tools
  if (!isAgent && allowedTools.length > 0) {
    newLines.push('tools:');
    for (const tool of allowedTools) {
      newLines.push(`  ${convertToolName(tool)}: true`);
    }
  }

  // Rebuild frontmatter (body already has tool names converted)
  const newFrontmatter = newLines.join('\n').trim();
  return `---\n${newFrontmatter}\n---${body}`;
}

// ── Agent converters — #1182 extraction ─────────────────────────────────────
// These were previously only in bin/install.js. Extracted here so the module
// is self-contained and #1173 descriptor-driven dispatch can call them without
// reaching through the Installer Module.
// NOTE: Do NOT remove the inline copies from bin/install.js in this PR —
// that is #1175. This PR only adds them to the module's export surface.

// Tool name mapping from Claude Code to Antigravity
// Antigravity uses Gemini's snake_case built-in tool names
// #4705: values are Antigravity-NATIVE tool names per the documented subagent
// contract (antigravity.google/docs/subagents: view_file, replace_file_content,
// grep_search, run_command are the documented examples; the catalog is
// non-exhaustive, so unmapped entries keep their best-known grant rather than
// being dropped — dropping would silently remove a restriction). The old
// values were Gemini CLI dialect names, which Antigravity's tool validation
// does not document and may hang the subagent on.
const claudeToAntigravityTools = {
  Read: 'view_file',
  Write: 'write_file',
  Edit: 'replace_file_content',
  Bash: 'run_command',
  Glob: 'glob',
  Grep: 'grep_search',
  WebSearch: 'google_web_search',
  WebFetch: 'web_fetch',
  TodoWrite: 'write_todos',
};

/**
 * Convert a Claude Code tool name to Antigravity format
 * - Applies Claude→Antigravity mapping (Read→read_file, Bash→run_shell_command, etc.)
 * - Filters out MCP tools (mcp__*) — they are auto-discovered at runtime in Antigravity
 * - Filters out Task/Agent — agents are auto-registered as tools in Antigravity
 * @returns {string|null} Antigravity tool name, or null if tool should be excluded
 */
function convertAntigravityToolName(claudeTool) {
  // MCP tools: exclude — auto-discovered from mcpServers config at runtime
  if (claudeTool.startsWith('mcp__')) {
    return null;
  }
  // Task/Agent: exclude — agents are auto-registered as callable tools.
  // AskUserQuestion: exclude — Antigravity (Gemini tool dialect) does not expose
  // an ask_user tool; emitting it causes frontmatter validation errors (#3362).
  // Skill/SlashCommand: exclude — Antigravity (Gemini tool dialect) has no 'skill'
  // built-in tool; the lowercase fallback would emit an invalid
  // 'skill'/'slashcommand' name that fails frontmatter validation
  // (tools.N: Invalid tool name) and aborts the entire agent load (#1394).
  if (
    claudeTool === 'Task' ||
    claudeTool === 'Agent' ||
    claudeTool === 'AskUserQuestion' ||
    claudeTool === 'ask_user' ||
    claudeTool === 'Skill' ||
    claudeTool === 'SlashCommand'
  ) {
    return null;
  }
  // Check for explicit mapping
  if (claudeToAntigravityTools[claudeTool]) {
    return claudeToAntigravityTools[claudeTool];
  }
  // Default: lowercase
  return claudeTool.toLowerCase();
}

/**
 * Convert a Claude agent (.md) to an Antigravity agent.
 * Uses Antigravity's Gemini tool dialect since Antigravity runs on Gemini 3 backend.
 */
function convertClaudeAgentToAntigravityAgent(content, isGlobal = false) {
  const converted = convertClaudeToAntigravityContent(content, isGlobal);
  const { frontmatter, body } = extractFrontmatterAndBody(converted);
  if (!frontmatter) return converted;

  const name = extractFrontmatterField(frontmatter, 'name') || 'unknown';
  const description = extractFrontmatterField(frontmatter, 'description') || '';
  const color = extractFrontmatterField(frontmatter, 'color');
  const toolsRaw = extractFrontmatterField(frontmatter, 'tools') || '';

  // Map tools to Antigravity equivalents (reuse existing convertAntigravityToolName)
  const claudeTools = toolsRaw.split(',').map(t => t.trim()).filter(Boolean);
  const mappedTools = claudeTools.map(t => convertAntigravityToolName(t)).filter(Boolean);

  // #2876: quote description for the same reason as the skill variant.
  // #4705: tools is a YAML SEQUENCE of native names (one `- name` item per
  // line), not a comma-separated scalar. Empty mapped set -> `tools: []` so an
  // agent whose every tool was filtered stays explicitly restricted.
  const toolsBlock = mappedTools.length > 0
    ? `tools:\n${mappedTools.map((t) => `- ${t}`).join('\n')}\n`
    : 'tools: []\n';
  let fm = `---\nname: ${name}\ndescription: ${yamlQuote(description)}\n${toolsBlock}`;
  if (color) fm += `color: ${color}\n`;
  fm += '---';

  return `${fm}\n${body}`;
}

/**
 * Convert Claude Code agent markdown to Cursor agent format.
 * Strips frontmatter fields Cursor doesn't support (color, skills),
 * converts tool references, and adds a role context header.
 */
function convertClaudeAgentToCursorAgent(content) {
  const converted = convertClaudeToCursorMarkdown(content);

  const { frontmatter, body } = extractFrontmatterAndBody(converted);
  if (!frontmatter) return converted;

  const name = extractFrontmatterField(frontmatter, 'name') || 'unknown';
  const description = extractFrontmatterField(frontmatter, 'description') || '';

  const cleanFrontmatter = `---\nname: ${yamlIdentifier(name)}\ndescription: ${yamlQuote(toSingleLine(description))}\n---`;

  return `${cleanFrontmatter}\n${body}`;
}

/**
 * Convert a Claude Code agent .md for ZCode (#3384).
 *
 * ZCode is Claude-shaped (same frontmatter, same named-dispatch subagents), so
 * the file is preserved verbatim EXCEPT the `tools:` grant list: ZCode's
 * dispatcher treats every `mcp__<server>__*` entry as a REQUIRED MCP server and
 * hard-fails the subagent spawn (CONFIGURATION_ERROR: "Required MCP server is
 * not connected") whenever it is not connected, whereas Claude Code treats the
 * same entries as an optional allowlist. The `mcp__*` entries are stripped at
 * install time so subagent spawns succeed with zero MCP servers
 * configured; connected servers' tools remain reachable (auto-discovered by the
 * host, not granted by frontmatter).
 *
 * Line-surgical by design: ONLY `tools:` lines inside the frontmatter are
 * touched, so every other byte (description, color, commented-out blocks, the
 * body) survives identically. Handles both shapes MSD emits — the inline comma
 * list (`tools: A, B, C`) and the YAML block list (`tools:` + `- A` items).
 * An agent whose filtered grant list becomes empty (every grant was `mcp__*`)
 * drops the `tools:` key entirely: an absent key inherits the full toolkit,
 * which is the degrade-gracefully outcome, never a toolless subagent.
 *
 * Byte-identical for an agent with no `mcp__*` grants (the common case) and
 * for an agent with no frontmatter at all.
 */
/** Fail-closed: an undecodable scalar is dropped, never kept (ZCode's contract is "never emit mcp__*"). */
function zcodeKeepsGrant(rawTool: string): boolean {
  const decoded = decodeToolScalar(rawTool);
  return decoded !== null && !decoded.startsWith('mcp__');
}

function convertClaudeAgentToZcodeAgent(content) {
  // A double-quoted YAML scalar may encode the leading "m" in mcp__ as an
  // escape, so only skip the shared scalar-decoder scan when neither form is
  // present. The unchanged scan below still preserves byte-identical content.
  if (!content.includes('mcp__') && !content.includes('\\')) return content;

  const lines = content.split('\n');
  if (lines[0] !== '---') return content;
  let fmEnd = -1;
  for (let i = 1; i < lines.length; i++) {
    if (lines[i] === '---') {
      fmEnd = i;
      break;
    }
  }
  if (fmEnd === -1) return content; // unterminated frontmatter — leave verbatim

  const out = [];
  let changed = false;
  let i = 1;
  while (i < fmEnd) {
    const line = lines[i];
    const inlineTools = /^tools:[ \t]*(.+)$/.exec(line);
    // A header that is ONLY a comment (`tools: # note`) is not real inline
    // content — fall through to the block-list scan below instead of
    // matching here, or a following block list's mcp__* items never get
    // scanned and leak through unstripped.
    const commentOnlyHeader = inlineTools !== null && inlineTools[1].trim().startsWith('#');
    if (inlineTools && !commentOnlyHeader) {
      const grants = splitToolScalars(inlineTools[1]).map((tool) => tool.trim()).filter((tool) => tool !== '');
      const kept = grants.filter((tool) => zcodeKeepsGrant(tool));
      if (kept.length === grants.length) {
        out.push(line); // no mcp__* grants — keep the line byte-identical
      } else if (kept.length > 0) {
        out.push(`tools: ${kept.join(', ')}`);
        changed = true;
      } else {
        changed = true; // every grant was mcp__*: drop the tools key entirely
      }
      i++;
      continue;
    }
    if (/^tools:[ \t]*$/.test(line) || commentOnlyHeader) {
      // Block-list form: collect the following `- item` lines.
      const items = [];
      let j = i + 1;
      while (j < fmEnd && /^([ \t]*)-[ \t]*(\S.*)$/.test(lines[j])) {
        items.push(lines[j]);
        j++;
      }
      const kept = items.filter((item) => {
        const name = /^([ \t]*)-[ \t]*(\S.*)$/.exec(item)[2].trim();
        return zcodeKeepsGrant(name);
      });
      if (kept.length !== items.length) {
        changed = true;
        if (kept.length > 0) {
          out.push(line);
          out.push(...kept);
        } // else: drop the tools key and all its items
      } else {
        out.push(line, ...items);
      }
      i = j;
      continue;
    }
    out.push(line);
    i++;
  }
  if (!changed) return content;
  // Opening delimiter + transformed frontmatter + closing delimiter + body.
  out.unshift(lines[0]);
  out.push(...lines.slice(fmEnd));
  return out.join('\n');
}

/**
 * Convert Claude Code agent markdown to Codex agent format.
 * Applies base markdown conversions, then adds a <codex_agent_role> header
 * and cleans up frontmatter (removes tools/color fields).
 */
function convertClaudeAgentToCodexAgent(content) {
  const converted = convertClaudeToCodexMarkdown(content);

  const { frontmatter, body } = extractFrontmatterAndBody(converted);
  if (!frontmatter) return converted;

  const name = extractFrontmatterField(frontmatter, 'name') || 'unknown';
  const description = extractFrontmatterField(frontmatter, 'description') || '';
  const tools = extractFrontmatterField(frontmatter, 'tools') || '';

  const roleHeader = `<codex_agent_role>
role: ${name}
tools: ${tools}
purpose: ${toSingleLine(description)}
</codex_agent_role>`;

  const cleanFrontmatter = `---\nname: ${yamlQuote(name)}\ndescription: ${yamlQuote(toSingleLine(description))}\n---`;

  return `${cleanFrontmatter}\n\n${roleHeader}\n${body}`;
}

// ── End agent converters #1182 ───────────────────────────────────────────────

/**
 * Shared SKILL.md writer for the OpenCode-family runtimes. OpenCode discovers
 * skills as `skills/<name>/SKILL.md` (https://opencode.ai/docs/skills).
 *
 * The skill body reuses the runtime's command-frontmatter converter for tool,
 * path, and `/msd:`→`/msd-` body rewrites, then rebuilds a minimal skill
 * frontmatter: only `name` (lowercase-hyphen, must match the containing
 * directory) and `description` (1–1024 chars) are emitted, per the OpenCode
 * skill spec. The command's `tools:`/`permission:` block is intentionally
 * dropped — OpenCode skills are loaded on-demand via the native skill tool and
 * inherit the calling agent's permissions.
 *
 * @param {string} content - Claude command markdown (with YAML frontmatter)
 * @param {string} skillName - Skill directory name (e.g. msd-help)
 * @param {(content: string) => string} frontmatterConverter - runtime command converter
 * @returns {string} SKILL.md content
 */
function convertClaudeCommandToOpencodeFamilySkill(content, skillName, frontmatterConverter) {
  const converted = frontmatterConverter(content);
  const { frontmatter, body } = extractFrontmatterAndBody(converted);
  let description = `Run MSD workflow ${skillName}.`;
  if (frontmatter) {
    const maybeDescription = extractFrontmatterField(frontmatter, 'description');
    if (maybeDescription) {
      description = maybeDescription;
    }
  }
  description = toSingleLine(description);
  // OpenCode skill descriptions must be 1–1024 characters.
  if (description.length > 1024) {
    description = `${description.slice(0, 1021)}...`;
  }
  // `name` must be lowercase alphanumeric with single-hyphen separators and
  // match the containing directory name (the staged dir is `${skillName}/`).
  const name = yamlIdentifier(skillName);
  return `---\nname: ${name}\ndescription: ${yamlQuote(description)}\n---\n\n${body.trimStart()}`;
}

/**
 * Convert a Claude command (.md) to an OpenCode skill (SKILL.md).
 * Thin wrapper over the shared OpenCode-family writer.
 */
function convertClaudeCommandToOpencodeSkill(content, skillName) {
  return convertClaudeCommandToOpencodeFamilySkill(
    content,
    skillName,
    (c) => convertClaudeToOpencodeFrontmatter(c),
  );
}

// ── Rewrite engine — ADR-1508 Phase 2 ───────────────────────────────────────
// Relocated from bin/install.js (#1511). Behavior is byte-for-behavior identical
// to the originals; the only change is the injected `attribution` 5th param in
// _applyRuntimeRewrites (replacing the internal getCommitAttribution() call).

/**
 * #4377: is the project-relative include style opted in?
 *
 * Dual-sourced exactly like `--portable-hooks`/`MSD_PORTABLE_HOOKS`:
 * `bin/install.js` sets the variable when the flag is passed, so the flag and
 * the environment cannot disagree, and every seam that computes a path prefix
 * (the installer copy path, the install engine, the two rewrite entry points,
 * the install plan, and `applySurface`) reads the same answer without six signatures having to
 * grow a parameter each and stay in sync.
 *
 * Opt-in, not the new default. Making relative the default would change every
 * existing single-checkout local install — which works today — to fix a
 * multi-worktree case those users do not have.
 *
 * @param env - Environment to read (injectable for tests).
 * @returns Whether local installs should emit project-relative includes.
 */
function relativeIncludesEnabled(env = process.env): boolean {
  return env.MSD_RELATIVE_INCLUDES === '1';
}

/**
 * Compute the path prefix for a runtime install.
 * Global installs under $HOME use $HOME/... form; others use the resolved target.
 * isOpencode excludes OpenCode (uses ~/.config/opencode which breaks $HOME shorthand).
 * isWindowsHost is not used today but reserved for future Windows-specific logic.
 *
 * #4377: a LOCAL install can instead emit a project-relative prefix, so a repo
 * worked from several git worktrees does not get every worktree's `@` includes
 * baked to whichever checkout happened to run the installer. Absolute is still
 * the default; `projectRelative` opts in.
 *
 * `localDirName` is the runtime's own `localConfigDir` descriptor value
 * (via `getDirName`), never a hardcoded literal — the same value the rewrite
 * engine already uses for its `./.claude/` -> `./<dir>/` substitutions, and
 * exactly what `resolveScope` joins onto the cwd to produce `resolvedTarget`
 * for a local install. Antigravity has shipped this shape for local installs
 * since it was added, with a hardcoded `.agents/`; this is the same behavior,
 * derived instead of written down.
 *
 * Fails safe to the absolute prefix: no opt-in, a global install, a missing
 * dir name, or the `configHome.kind === 'none'` sentinel all fall through. A
 * wrong-but-absolute include still resolves to a real file; a wrong relative
 * one silently resolves against whatever the reader's cwd happens to be.
 *
 * @private — exported as `_computePathPrefix` for tests.
 */
function computePathPrefix({
  isGlobal,
  isOpencode,
  isWindowsHost: _isWindowsHost,
  resolvedTarget,
  homeDir,
  projectRelative = relativeIncludesEnabled(),
  localDirName,
  projectRoot = process.cwd(),
  projectRelativePath,
}) {
  // #1615: normalize Windows backslashes to forward slashes. This prefix is
  // substituted into markdown @-references,
  // which use POSIX paths universally. Idempotent on POSIX (no backslashes).
  // Without this, path.join on Windows produces a backslash prefix that
  // leaks into markdown content and breaks cross-platform substring checks.
  // See DEFECT.WINDOWS-PATH-LEAK-IN-MARKDOWN-CONTENT in CONTEXT.md.
  const posixTarget = posixNormalize(String(resolvedTarget));
  const posixHome = homeDir ? posixNormalize(String(homeDir)) : homeDir;
  if (isGlobal && posixTarget.startsWith(posixHome) && !isOpencode) {
    return '$HOME' + posixTarget.slice(posixHome.length) + '/';
  }
  if (!isGlobal && projectRelative) {
    // An explicit local config dir need not be the descriptor's conventional
    // `.claude`-style directory. Derive from the resolved target first; only
    // use the descriptor as the legacy fallback when no project root exists.
    const relative = projectRelativePrefix(projectRelativePath)
      || projectRelativePrefixFromProjectRoot(projectRoot, resolvedTarget)
      || projectRelativePrefix(localDirName);
    if (relative) return relative;
  }
  return `${posixTarget}/`;
}

/** Return a safe project-relative prefix for a resolved install target. */
function projectRelativePrefixFromProjectRoot(projectRoot: unknown, resolvedTarget: unknown): string {
  if (typeof projectRoot !== 'string' || typeof resolvedTarget !== 'string') return '';
  const relative = posixNormalize(path.relative(projectRoot, resolvedTarget));
  if (!relative || relative === '.' || relative === '..' || relative.startsWith('../') || path.isAbsolute(relative)) return '';
  return projectRelativePrefix(relative);
}

/**
 * A runtime installed directly at the project root cannot use its descriptor
 * directory in a project-relative include: that directory was never created.
 */
function localIncludeDirName(runtime: string): string | undefined {
  return _hostBehaviors(runtime).localTargetIsProjectRoot === true ? undefined : getDirName(runtime);
}

/**
 * #4377: the project-relative prefix for a local install, or `''` when the
 * runtime cannot express one and the caller must fall back to absolute.
 *
 * Rejects the `configHome.kind === 'none'` sentinel (a runtime with no local
 * config dir at all — interpolating it would produce a literal
 * `(no-local-config-dir)/` path segment), anything absolute, and anything that
 * climbs out of the project with `..`. Trailing slashes are normalized so a
 * descriptor value written either way yields one prefix.
 *
 * @param localDirName - The runtime's `localConfigDir` descriptor value.
 * @returns A `dir/` prefix, or `''` to signal "use the absolute form".
 */
function projectRelativePrefix(localDirName): string {
  if (typeof localDirName !== 'string' || localDirName.length === 0) return '';
  if (localDirName === runtimeNamePolicy.NO_LOCAL_CONFIG_DIR_SENTINEL) return '';
  const normalized = posixNormalize(localDirName).replace(/\/+$/, '');
  if (!normalized || normalized.startsWith('/') || /^[A-Za-z]:/.test(normalized)) return '';
  // Reject a climb in ANY segment, not only at the beginning. posixNormalize
  // deliberately normalizes separators rather than resolving path segments,
  // so `nested/../../outside` must be caught explicitly here.
  if (normalized.split('/').includes('..')) return '';
  return `${normalized}/`;
}

/**
 * Canonical list of every non-Claude runtime that msd-core emits artifacts for.
 * DERIVED from the capability registry (ADR-1239 Phase B, #1679) — the registry's
 * `runtimes` map is the single source of truth for runtime identity, so the
 * non-Claude set is its key set minus 'claude'. This replaces a hand-maintained
 * literal that had to be kept in sync with bin/install.js and getDirName(), and
 * can no longer drift from the registry. Exported so tests import one source (#1521).
 */
const NON_CLAUDE_RUNTIMES: string[] = Object.keys(capabilityRegistry.runtimes)
  .filter((id) => id !== 'claude')
  .sort();

/**
 * #2652: The isolation a runtime can actually negotiate at dispatch time,
 * resolved from the registry exactly as `msd_run query dispatch-isolation`
 * resolves it at runtime (`routeDispatchIsolation`, msd-core/bin/msd-tools.cjs):
 * the declared value must be in the closed vocabulary, a `harness-worktree`
 * host must also declare the flag the scheduler passes, and an
 * `orchestrator-worktree` host must carry a descriptor that resolves. Anything
 * else — unknown runtime, `undocumented`, out-of-vocabulary, a throw — is
 * `none` (ADR-1239, "Fail-closed").
 *
 * Install time cannot know the worktree path a future dispatch will target, so
 * the descriptor is probed with a placeholder; `resolveOrchestratorExec` fails
 * only on descriptor shape, never on a well-formed target's value.
 *
 * @private — exported as `_negotiatedDispatchIsolation` for tests.
 */
function _negotiatedDispatchIsolation(runtime: string): string {
  try {
    const runtimeEntry = capabilityRegistry?.runtimes?.[runtime] ?? null;
    const declared = runtimeEntry?.runtime?.hostIntegration?.dispatch?.isolation ?? null;

    if (declared === 'harness-worktree') {
      const declaredFlag = runtimeEntry?.runtime?.harnessIsolationFlag ?? null;
      return typeof declaredFlag === 'string' && declaredFlag.length > 0
        ? 'harness-worktree'
        : 'none';
    }

    if (declared === 'orchestrator-worktree') {
      return hostIntegration.resolveOrchestratorExec(
        runtimeEntry?.runtime?.orchestratorExec,
        '/msd-orchestrator-worktree-probe',
      ).ok
        ? 'orchestrator-worktree'
        : 'none';
    }

    return 'none';
  } catch {
    return 'none';
  }
}

/**
 * #1521: Every non-Claude runtime resolves its own runtime identity from a
 * runtime-neutral config. Stamped into the emitted workflow runtime-resolution
 * blocks. (Generalizes the Codex-only #1515 fix.)
 *
 * #1521 also stamped `workflow.use_worktrees` to default false for every
 * non-Claude runtime, because MSD's worktree isolation was Claude Code's
 * `isolation="worktree"` spawn parameter and no other runtime honored it.
 * #2584 removed that premise: isolation is now a negotiated capability
 * (`dispatch.isolation`), and Cursor declares `harness-worktree` while Codex
 * and OpenCode declare `orchestrator-worktree`. Stamping the
 * false default for those hosts resolved `USE_WORKTREES=false` before
 * `dispatch.isolation` was ever consulted, so a runtime that declares worktree
 * support still got `ISOLATION=none` — judged by its name after all, which is
 * the defect #2652 exists to remove. The stamp is therefore scoped to the
 * runtimes whose negotiated isolation really is `none`, where the default it
 * writes is the outcome the resolver would reach anyway.
 *
 * @private — exported as `_stampNonClaudeRuntimeDefaults` for tests.
 */
function _stampNonClaudeRuntimeDefaults(content: string, runtime: string): string {
  if (_negotiatedDispatchIsolation(runtime) === 'none') {
    content = content.replace(
      /config-get workflow\.use_worktrees --raw 2>\/dev\/null \|\| echo "true"/g,
      'config-get workflow.use_worktrees --default false --raw 2>/dev/null || echo "false"',
    );
  }
  content = content.replace(
    /config-get runtime --default claude --raw 2>\/dev\/null \|\| echo "claude"/g,
    `config-get runtime --default ${runtime} --raw 2>/dev/null || echo "${runtime}"`,
  );
  return content;
}

/**
 * #3544 (extending #3133's fix): restore `@$HOME<suffix>` `@`-file-reference
 * lines back to their tilde equivalent (`@~<suffix>`) in Claude-emitted
 * content whose pathPrefix is the `$HOME` form. This is a NARROW,
 * context-sensitive correction layered on top of the blanket `~/.claude/` /
 * `$HOME/.claude/` -> pathPrefix substitution every Claude emit path
 * applies: that blanket substitution MUST keep emitting `$HOME` for global
 * installs — shell commands embedded in workflow/command bodies (e.g.
 * `node "$HOME/.claude/msd-core/bin/msd-tools.cjs"`) need it, since `~` does
 * not expand inside double-quoted shell strings (#1284). But Claude Code's
 * own `@`-import resolver does the opposite: it documents `~` expansion and
 * does NOT expand `$HOME`. That is not merely undocumented — a controlled
 * `/context` measurement showed an `@$HOME/…` import loading nothing (see
 * .msd/bug/fix-3544-home-expansion-spec-tree/10-diagnosis.md's ADDENDUM). No
 * automated test can verify *resolution* inside a live Claude Code session
 * (nothing in CI can spawn one and read `/context`); every test here — unit
 * and spawned-installer alike — verifies only the emitted STRING takes the
 * `~` form Claude Code documents as expanding. A single pathPrefix string
 * cannot satisfy both the shell and the `@`-import consumer, so this runs as
 * a second, `@`-anchored pass AFTER the blanket substitution.
 *
 * #3133 first applied this restore inline in `_applyRuntimeRewrites`'s
 * `case 'claude'` below (the skill/command staging pipeline). #3544 found
 * the identical defect in bin/install.js's `copyWithPathReplacement` — the
 * `msd-core/` spec-tree emit path, which never had the restore step, so
 * every `@~/.claude/msd-core/…` include in a global install's workflows/
 * references tree silently resolved to nothing (54 includes across 22 files
 * on a live install, per the diagnosis). Both call sites now share this one
 * implementation instead of drifting independently (DEFECT.GENERATIVE-FIX).
 *
 * No-op unless `pathPrefix` is the `$HOME` form — local installs already
 * bake an absolute, `@`-resolvable pathPrefix and are unaffected, as are
 * every non-Claude runtime (never called for them).
 *
 * #3544 review (2nd pass): the first cut of this function hardcoded the
 * literal `.claude/` segment, so it silently no-opped for any global install
 * under a non-default `--config-dir` (e.g. `~/.claude-work`) — reproducing
 * the exact defect #3544 fixes, just one directory name later. This ALSO
 * corrects the same latent gap in #3133's original path, since both call
 * sites share this one implementation. Fixed by deriving the rewrite from
 * `pathPrefix` itself rather than a hardcoded directory name: the tilde
 * equivalent of any `$HOME`-form prefix is `'~' + pathPrefix.slice(5)`
 * (`'$HOME'.length === 5`), so the transform generalizes to any config-dir
 * name with no runtime-specific literal.
 *
 * #3544 review (2nd pass), quote-awareness: the anchor is a negative
 * lookbehind for a preceding quote character, NOT a line-start anchor —
 * Claude Code documents `@`-references as valid "anywhere in your
 * CLAUDE.md" (e.g. `See @README for project overview`), so anchoring to
 * line-start would miss a legitimate mid-line reference. The lookbehind
 * instead guards the one demonstrated false-positive: a quoted shell string
 * like `echo "@$HOME/.claude/x"`, where rewriting `$HOME` to `~` inside
 * double quotes reintroduces the #1284 failure mode (`~` does not expand in
 * double-quoted shell). Deliberately NOT fenced-code-block aware (unlike
 * `resolveSpecRootReference`'s `scanFencedBlocks` use above): this pass
 * targets genuine `@`-import lines and inline shell references across the
 * whole emitted corpus, and today there are zero occurrences anywhere in the
 * tree of an `@$HOME<suffix>` sequence inside a fenced code block (the
 * quote-guard already closes the one reachable false-positive class).
 * Layering `scanFencedBlocks` on top would roughly double this function's
 * size to guard an undemonstrated case — the opposite of the brief's
 * "simpler, not more complex" direction. If a fenced example ever needs this
 * literal sequence, add fence-awareness then, with a regression test proving
 * the fence is real.
 *
 * @private — exported as `_restoreClaudeGlobalAtRefTilde` for tests and for
 * bin/install.js's `copyWithPathReplacement`.
 */
function restoreClaudeGlobalAtRefTilde(content, pathPrefix) {
  if (typeof pathPrefix !== 'string' || !pathPrefix.startsWith('$HOME')) return content;
  const tildeEquivalent = '~' + pathPrefix.slice('$HOME'.length);
  const atRefRe = new RegExp(`(?<!["'])@${escapeRegExp(pathPrefix)}`, 'g');
  // Function replacement, not a string. A string replacement treats `$&` and the
  // backtick-dollar form in the SUBSTITUTION as special patterns, so a --config-dir
  // containing either corrupts output: `$HOME/.cl$&ude/` yielded
  // `@~/.cl@$HOME/.cl$&ude/ude/x`, and the backtick form silently DROPPED text.
  // Pre-existing, and #3719 adds a THIRD call site to this sink — which is how the
  // previous two came to share the defect in the first place.
  return content.replace(atRefRe, () => `@${tildeEquivalent}`);
}

/**
 * Apply the per-runtime rewrite table to a single content string.
 * Relocated from bin/install.js `_applyRuntimeRewrites`.
 *
 * The 5th `attribution` param replaces the internal getCommitAttribution() call
 * so the function is pure (no config I/O). Pass the resolved attribution value
 * from the installer; pass `undefined` to leave Co-Authored-By lines untouched.
 *
 * @private — exported as `_applyRuntimeRewrites` for tests.
 */
/**
 * #4377: is this prefix a project-relative one?
 *
 * Anything not rooted -- no leading `/`, no `$HOME`, no `~`, no drive letter.
 * Used only to decide whether the shell-default guard below needs to run, so
 * an absolute install is byte-for-byte untouched by any of this.
 *
 * @param pathPrefix - The computed prefix.
 * @returns Whether it resolves relative to something.
 */
function isRelativePathPrefix(pathPrefix): boolean {
  if (typeof pathPrefix !== 'string' || pathPrefix.length === 0) return false;
  return !(pathPrefix.startsWith('/')
    || pathPrefix.startsWith('$HOME')
    || pathPrefix.startsWith('~')
    || /^[A-Za-z]:/.test(pathPrefix));
}

/**
 * #4377: shield `${VAR:-default}` shell defaults from a RELATIVE path prefix.
 *
 * The runtime launcher snippet probes for msd-tools through a chain of shell
 * defaults -- `${CLAUDE_CONFIG_DIR:-$HOME/.claude}/msd-core/bin/...`, one per
 * runtime. Those are shell word expansions, not markdown `@` includes, and
 * they are the one place where substituting a project-relative prefix makes
 * things WORSE rather than better: `$HOME/.claude` resolves the same from
 * anywhere, while a bare `.claude` resolves against whatever directory the
 * shell happens to be sitting in. Trading an include that points at the wrong
 * checkout for a path that points at nothing is not a fix.
 *
 * The issue asked for project-relative INCLUDES, and this keeps the change to
 * exactly that. The launcher already handles the multi-worktree case on its
 * own, and better -- it probes `$(git rev-parse --show-toplevel)/.claude/...`
 * first, so it finds the current worktree's copy long before it reaches these
 * defaults.
 *
 * The mask token is `@@MSD4377:<n>@@`. It has to survive every substitution in
 * the rewrite body untouched, so it deliberately contains no `.claude`, no
 * `~`, no `$HOME` and no path separator -- there is nothing in it for those
 * regexes to match. A collision would need that literal to already exist in
 * the shipped corpus, which is asserted against in the tests.
 *
 * Only runs when the prefix is relative, so an absolute install never sees
 * this transformation at all.
 *
 * @param content - The body being rewritten.
 * @param rewrite - The substitution pass to run on the unguarded remainder.
 * @returns The rewritten body, with every shell default restored verbatim.
 */
function withShellDefaultsPreserved(content, rewrite) {
  const preserved: string[] = [];
  let masked = '';
  let copiedThrough = 0;
  let searchFrom = 0;

  // Scan balanced `${...}` expansions instead of stopping at the first `}`.
  // The launcher has nested defaults such as `${A:-${B:-$HOME/.x}}`; a
  // single `[^}]*` regex only recognizes a prefix of that expression and
  // makes preservation depend accidentally on where the rewritten text sits.
  while (searchFrom < content.length) {
    const start = content.indexOf('${', searchFrom);
    if (start === -1) break;
    const opener = /^\$\{[A-Za-z_][A-Za-z0-9_]*:-/.exec(content.slice(start));
    if (!opener) {
      searchFrom = start + 2;
      continue;
    }

    let depth = 1;
    let end = start + opener[0].length;
    while (end < content.length && depth > 0) {
      if (content.startsWith('${', end)) {
        depth += 1;
        end += 2;
        continue;
      }
      if (content[end] === '}') depth -= 1;
      end += 1;
    }
    if (depth !== 0) {
      searchFrom = start + 2;
      continue;
    }

    masked += content.slice(copiedThrough, start);
    preserved.push(content.slice(start, end));
    masked += `@@MSD4377:${preserved.length - 1}@@`;
    copiedThrough = end;
    searchFrom = end;
  }
  masked += content.slice(copiedThrough);
  return rewrite(masked).replace(/@@MSD4377:(\d+)@@/g, (_m, i) => preserved[Number(i)]);
}

function _applyRuntimeRewrites(content, runtime, pathPrefix, isGlobal = false, attribution = undefined) {
  // #4377: with a project-relative prefix, run the whole substitution body
  // with `${VAR:-default}` shell defaults masked out, so the launcher shim
  // keeps its absolute fallbacks. A no-op for the absolute (default) prefix.
  if (isRelativePathPrefix(pathPrefix)) {
    return withShellDefaultsPreserved(
      content,
      (masked) => _applyRuntimeRewritesInner(masked, runtime, pathPrefix, isGlobal, attribution),
    );
  }
  return _applyRuntimeRewritesInner(content, runtime, pathPrefix, isGlobal, attribution);
}

function _applyRuntimeRewritesInner(content, runtime, pathPrefix, _isGlobal = false, attribution = undefined) {
  const dirName = getDirName(runtime);
  const normalizedPathPrefix = pathPrefix.replace(/\/$/, '');

  content = filterRuntimeNotesForTarget(content, runtime);

  // #1521: stamp runtime identity + use_worktrees=false for every non-Claude runtime
  // before brand-specific path rewrites, so the replace operates on the pristine
  // source line and is idempotent regardless of subsequent path substitutions.
  if (runtime !== 'claude') {
    content = _stampNonClaudeRuntimeDefaults(content, runtime);
  }

  switch (runtime) {
    case 'codex':
      content = content.replace(/~\/\.claude\//g, pathPrefix);
      content = content.replace(/\$HOME\/\.claude\//g, pathPrefix);
      content = content.replace(/\.\/\.claude\//g, `./${dirName}/`);
      content = content.replace(/~\/\.codex\//g, pathPrefix);
      // #1515 stamp moved to _stampNonClaudeRuntimeDefaults (#1521 generalisation).
      content = processAttribution(content, attribution);
      break;

    case 'cursor':
      content = content.replace(/~\/\.claude\//g, pathPrefix);
      content = content.replace(/\$HOME\/\.claude\//g, pathPrefix);
      content = content.replace(/\.\/\.claude\//g, `./${dirName}/`);
      content = content.replace(/~\/\.claude(?![\w-])/g, normalizedPathPrefix);
      content = content.replace(/\$HOME\/\.claude(?![\w-])/g, normalizedPathPrefix);
      content = content.replace(/\.\/\.claude(?![\w-])/g, `./${dirName}`);
      content = content.replace(/~\/\.cursor\//g, pathPrefix);
      content = processAttribution(content, attribution);
      break;

    case 'antigravity':
      content = processAttribution(content, attribution);
      break;

    case 'claude':
      content = content.replace(/~\/\.claude\//g, pathPrefix);
      content = content.replace(/\$HOME\/\.claude\//g, pathPrefix);
      content = content.replace(/\.\/\.claude\//g, `./${dirName}/`);
      // #3133 / #3544: restore @-file-reference lines to the tilde form
      // Claude actually expands — see restoreClaudeGlobalAtRefTilde's doc
      // comment above for why this must be a separate, @-anchored pass.
      content = restoreClaudeGlobalAtRefTilde(content, pathPrefix);
      content = processAttribution(content, attribution);
      break;

    case 'zcode':
      // #4002: ZCode is a Claude-Code-shaped host (dot-home `.zcode`, `@~`-ref
      // expansion, `~/.zcode/...` documented paths) whose commands install with
      // `converter: null` — this pass is their only chance to receive
      // runtime-correct paths. Same shape as `claude`, including the tilde
      // restore: the tilde form is what ZCode expands and what its docs use.
      // `${_MSD_RUNTIME_ROOT}/.claude/…` matches none of these regexes and
      // survives as the project-local fallback, exactly as on every sibling.
      content = content.replace(/~\/\.claude\//g, pathPrefix);
      content = content.replace(/\$HOME\/\.claude\//g, pathPrefix);
      content = content.replace(/\.\/\.claude\//g, `./${dirName}/`);
      content = restoreClaudeGlobalAtRefTilde(content, pathPrefix);
      content = processAttribution(content, attribution);
      break;

    default:
      // Unknown runtime — no rewrites (OpenCode handled by its own install path).
      break;
  }

  return content;
}

/**
 * LOW-LEVEL: In-place fs walk: rewrite all .md files under stagedDir.
 *
 * pathPrefix and attribution are passed in (already resolved by the caller).
 * Single owner of the walk loop — both the high-level rewriteStagedSkillBodies
 * and the install.js compat wrapper delegate here.
 *
 * @param stagedDir    directory of staged skill/agent files
 * @param runtime      canonical runtime ID
 * @param pathPrefix   trailing-slash path prefix (e.g. '$HOME/.cursor/')
 * @param isGlobal     true for global scope installs
 * @param attribution  Co-Authored-By value (string | null | undefined)
 */
function applyRuntimeContentRewritesInPlace(stagedDir, runtime, pathPrefix, isGlobal = false, attribution = undefined) {
  if (!installFs().existsSync(stagedDir)) return;

  const walkAndRewrite = (dir) => {
    for (const entry of installFs().readdirSync(dir, { withFileTypes: true })) {
      const fullPath = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        walkAndRewrite(fullPath);
      } else if (entry.name.endsWith('.md')) {
        let content = installFs().readFileSync(fullPath, 'utf8');
        content = _applyRuntimeRewrites(content, runtime, pathPrefix, isGlobal, attribution);
        installFs().writeFileSync(fullPath, content);
      }
    }
  };
  walkAndRewrite(stagedDir);
}

/**
 * LOW-LEVEL: Copy-to-temp then rewrite all .md files.
 *
 * pathPrefix and attribution are passed in (already resolved by the caller).
 * Single owner of the copy+rewrite loop — both the high-level
 * rewriteStagedCommandBodies and the install.js compat wrapper delegate here.
 *
 * IMPORTANT: always copies to a fresh mkdtemp dir — never mutates the source dir
 * (stageSkillsForProfile returns the source dir on full profile; mutation would
 * corrupt the package source).
 *
 * @param stagedDir    directory of staged flat .md command files
 * @param runtime      canonical runtime ID
 * @param pathPrefix   trailing-slash path prefix
 * @param isGlobal     true for global scope installs
 * @param attribution  Co-Authored-By value (string | null | undefined)
 * @returns {string} path to the temp dir (caller is responsible for cleanup)
 */
function applyRuntimeContentRewritesForCommandsInPlace(stagedDir, runtime, pathPrefix, isGlobal = false, attribution = undefined) {
  if (!installFs().existsSync(stagedDir)) return stagedDir;

  const tempDir = mkInstallTempDir('msd-cmd-rewrites-');
  try {
    for (const entry of installFs().readdirSync(stagedDir, { withFileTypes: true })) {
      if (!entry.isFile() || !entry.name.endsWith('.md')) continue;
      let content = installFs().readFileSync(path.join(stagedDir, entry.name), 'utf8');
      content = _applyRuntimeRewrites(content, runtime, pathPrefix, isGlobal, attribution);
      installFs().writeFileSync(path.join(tempDir, entry.name), content);
    }
  } catch (err) {
    try { installFs().rmSync(tempDir, { recursive: true, force: true }); } catch { /* best-effort */ }
    throw err;
  }
  return tempDir;
}

/**
 * #2873 (4b) — second pass over a staged skills directory, run strictly AFTER
 * `applyRuntimeContentRewritesInPlace`. That pass's `case 'claude':` branch
 * unconditionally rewrites any bare (non-`@`-prefixed) `~/.claude/` substring
 * in the body to the computed pathPrefix (`$HOME/.claude/` for a global
 * install) and restores ONLY the `@`-prefixed form back to `~`
 * (`@$HOME/.claude/` → `@~/.claude/`). `resolveSpecRootReference`'s
 * replacement text is deliberately imperative prose containing a literal,
 * non-`@`-prefixed `~/.claude/msd-core/workflows/<stem>.md` — running it
 * BEFORE the pass above would let that literal tilde text get silently
 * mangled into the undocumented `$HOME/` form the design explicitly rejects.
 * Running it here, after, means it only ever sees the FINAL
 * `@~/.claude/msd-core/workflows/<stem>.md` include line (which survives the
 * pass above intact via its own `@`-guarded restore).
 */
function applySpecRootReferenceToStagedSkills(stagedDir) {
  if (!installFs().existsSync(stagedDir)) return;
  const walk = (dir) => {
    for (const entry of installFs().readdirSync(dir, { withFileTypes: true })) {
      const fullPath = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        walk(fullPath);
      } else if (entry.name === 'SKILL.md') {
        const content = installFs().readFileSync(fullPath, 'utf8');
        const rewritten = resolveSpecRootReference(content);
        if (rewritten !== content) installFs().writeFileSync(fullPath, rewritten);
      }
    }
  };
  walk(stagedDir);
}

/**
 * HIGH-LEVEL: In-place fs walk: rewrite all .md files under stagedDir for the given runtime.
 *
 * Deep public seam (ADR-1508 Phase 2). Derives resolvedTarget/homeDir/isGlobal/pathPrefix/
 * attribution from opts, then delegates to applyRuntimeContentRewritesInPlace (single walk owner).
 *
 * @param stagedDir   directory of staged skill/agent files
 * @param opts.runtime          canonical runtime ID
 * @param opts.configDir        runtime config directory (absolute path)
 * @param opts.scope            'global' | 'local'
 * @param opts.homedir          optional homedir resolver (injectable for tests; defaults to os.homedir)
 * @param opts.platform         optional platform string (injectable for tests; defaults to process.platform)
 * @param opts.resolveAttribution  optional fn(runtime)→string|null|undefined; called once per invocation
 */
function rewriteStagedSkillBodies(stagedDir, opts) {
  const {
    runtime,
    configDir,
    scope = 'global',
    homedir = () => os.homedir(),
    platform = process.platform,
    resolveAttribution,
  } = opts;
  if (!installFs().existsSync(stagedDir)) return;

  const resolvedTarget = posixNormalize(path.resolve(configDir));
  const homeDir = posixNormalize(homedir());
  // #2870: `scope` is defaulted to 'global' above, so it is never undefined
  // here, and every reachable caller passes 'global' | 'local' | undefined —
  // isGlobalScope's throw-on-out-of-union case is unreachable at this site.
  const isGlobal = isGlobalScope(scope);
  const isOpencode = false;  // #2087: opencode installs via the combined-family engine path, never through the generic rewrite
  const isWindowsHost = platform === 'win32';
  // #4377: localDirName lets a local install emit a project-relative prefix
  // when opted in; ignored for a global install and when the opt-in is off.
  const pathPrefix = computePathPrefix({ isGlobal, isOpencode, isWindowsHost, resolvedTarget, homeDir, localDirName: localIncludeDirName(runtime) });
  const attribution = resolveAttribution ? resolveAttribution(runtime) : undefined;

  applyRuntimeContentRewritesInPlace(stagedDir, runtime, pathPrefix, isGlobal, attribution);
  // #2873 (4b): claude, global scope only — see
  // applySpecRootReferenceToStagedSkills's doc comment for why this MUST run
  // after the rewrite pass above, not before. `rewriteStagedSkillBodies` is
  // the skills-kind seam (`kind.kind === 'skills'`), so this never touches a
  // 'commands' or 'agents' kind body (rows 24/25 unaffected), and claude has
  // no skills-kind entry at local scope, so this is already structurally
  // scoped to global (row 23) — the explicit isGlobal check is defense-in-depth
  // against that descriptor wiring ever changing.
  if (runtime === 'claude' && isGlobal) {
    applySpecRootReferenceToStagedSkills(stagedDir);
  }
}

/**
 * HIGH-LEVEL: Copy-to-temp then rewrite all .md files for the given runtime.
 *
 * Deep public seam (ADR-1508 Phase 2). Derives resolvedTarget/homeDir/isGlobal/pathPrefix/
 * attribution from opts, then delegates to applyRuntimeContentRewritesForCommandsInPlace
 * (single copy+rewrite owner).
 *
 * @internal — symmetric companion to rewriteStagedSkillBodies; the deep-seam API for
 * command bodies. Production callers: applySurface (surface.cts) and the install path
 * in createRuntimeArtifactInstallPlan (runtime-artifact-install-plan.cts) — both keep
 * the returned temp dir alive until they have copied its contents out, then clean it up
 * in their own finally. (A test that treats this as a throwaway shared-tmp path will
 * race those live temp dirs under --test-concurrency; see #1575/#2090.)
 *
 * @returns {string} path to the temp dir (caller is responsible for cleanup)
 */
function rewriteStagedCommandBodies(stagedDir, opts) {
  const {
    runtime,
    configDir,
    scope = 'global',
    homedir = () => os.homedir(),
    platform = process.platform,
    resolveAttribution,
  } = opts;
  if (!installFs().existsSync(stagedDir)) return stagedDir;

  const resolvedTarget = posixNormalize(path.resolve(configDir));
  const homeDir = posixNormalize(homedir());
  // #2870: `scope` is defaulted to 'global' above, so it is never undefined
  // here, and every reachable caller passes 'global' | 'local' | undefined —
  // isGlobalScope's throw-on-out-of-union case is unreachable at this site.
  const isGlobal = isGlobalScope(scope);
  const isOpencode = false;  // #2087: opencode installs via the combined-family engine path, never through the generic rewrite
  const isWindowsHost = platform === 'win32';
  // #4377: localDirName lets a local install emit a project-relative prefix
  // when opted in; ignored for a global install and when the opt-in is off.
  const pathPrefix = computePathPrefix({ isGlobal, isOpencode, isWindowsHost, resolvedTarget, homeDir, localDirName: localIncludeDirName(runtime) });
  const attribution = resolveAttribution ? resolveAttribution(runtime) : undefined;

  return applyRuntimeContentRewritesForCommandsInPlace(stagedDir, runtime, pathPrefix, isGlobal, attribution);
}

/**
 * Normalize `/msd:<cmd>` colon refs in the agent body to `/msd-<cmd>` for
 * runtimes that declare `runtime.hostBehaviors.hyphenNameAgentBody` on their
 * descriptor (claude uses hyphen-`name:` frontmatter; cursor etc. self-convert
 * and don't declare the flag). Descriptor-
 * driven (ADR-1239 / #2092) — folded from the hardcoded
 * `HYPHEN_NAME_AGENT_RUNTIMES` allow-list set. Mirrors the per-file call in
 * bin/install.js line 9370 / `shouldNormalizeHyphenNamespaceInAgentBody`.
 *
 * @param content   raw agent file content (post-converter)
 * @param runtime   canonical runtime ID
 * @param cmdNames  msd command names from readMsdCommandNames()
 */
function normalizeAgentBodyForRuntime(content: string, runtime: string, cmdNames: string[]): string {
  if (_hostBehaviors(runtime).hyphenNameAgentBody !== true) return content;
  return transformContentToHyphen(content, cmdNames);
}

/**
 * Apply the 4 base `~/.claude/` path-prefix rewrites to a single agent content
 * string. Mirrors the inline agent loop in bin/install.js lines 9330-9340:
 *   ~/\.claude/ → pathPrefix
 *   $HOME/\.claude/ → pathPrefix
 *   ~/\.claude\b → normalizedPathPrefix
 *   $HOME/\.claude\b → normalizedPathPrefix
 *
 * Skipped for any runtime that declares `hostBehaviors.noPathRewrite`
 * (descriptor-driven, ADR-1239 / #2096 — folds the prior hardcoded
 * `runtime === 'antigravity'` literal; Antigravity does NOT do path rewrites
 * in the inline loop). NO stamp
 * (_stampNonClaudeRuntimeDefaults) — agents are NOT stamped in the inline loop.
 *
 * ADR-1235 §1: pre-converter cross-cutting for descriptor-driven agent pipeline.
 * Exported as `applyAgentPathRewrites` for testing and for injection into
 * stageAgentsForRuntimeWithConverter via agentCtx.
 *
 * @param content     raw agent file content
 * @param runtime     canonical runtime ID
 * @param pathPrefix  trailing-slash path prefix (e.g. '$HOME/.cursor/')
 * @returns content with path-prefix rewrites applied (or unchanged for noPathRewrite runtimes, e.g. antigravity)
 */
function applyAgentPathRewrites(content: string, runtime: string, pathPrefix: string): string {
  if (_hostBehaviors(runtime).noPathRewrite === true) return content;
  // #4377: the agents pipeline is the third emit path that substitutes this
  // prefix (skills/commands via _applyRuntimeRewrites, the msd-core spec tree
  // via copyWithPathReplacement, and here). All three carry the same guard:
  // with a project-relative prefix, `${VAR:-default}` shell defaults are
  // masked out so the runtime launcher keeps its absolute fallbacks. A no-op
  // for the absolute prefix. See withShellDefaultsPreserved for why.
  if (isRelativePathPrefix(pathPrefix)) {
    return withShellDefaultsPreserved(
      content,
      (masked) => applyAgentPathRewritesInner(masked, runtime, pathPrefix),
    );
  }
  return applyAgentPathRewritesInner(content, runtime, pathPrefix);
}

function applyAgentPathRewritesInner(content: string, runtime: string, pathPrefix: string): string {
  const normalizedPathPrefix = pathPrefix.replace(/\/$/, '');
  content = content.replace(/~\/\.claude\//g, pathPrefix);
  content = content.replace(/\$HOME\/\.claude\//g, pathPrefix);
  // #3719 review (MAJOR): a bare `\b` is satisfied by ANY non-word character,
  // including '-' — for a --config-dir whose name EXTENDS '.claude' (e.g.
  // '.claude-work'), this re-matched the '.claude' PREFIX of the emitted
  // '.claude-work' path and corrupted it to '.claude-work-work'. Guard with
  // the SAME negative-lookahead convention already used at
  // copyWithPathReplacement's call site (bin/install.js:7729-7730).
  content = content.replace(/~\/\.claude(?![\w-])/g, normalizedPathPrefix);
  content = content.replace(/\$HOME\/\.claude(?![\w-])/g, normalizedPathPrefix);
  // #3719: the THIRD emit path that needed this restore. #3133 added it to the
  // skill/command pipeline (`_applyRuntimeRewrites` case 'claude') and #3544 to
  // bin/install.js's spec-tree copy; the agents pipeline never got it, so every
  // `@~/.claude/...` include in a global Claude install shipped as `@$HOME/...`
  // and resolved to NOTHING (27 of 34 emitted agents, 103 lines).
  //
  // Guarded on `claude` for the same reason the sibling call site lives inside
  // `case 'claude'`: the helper self-guards only on the `$HOME` PREFIX, and every
  // runtime's global prefix is a `$HOME` form (`$HOME/.cursor/`, ...), so an
  // unguarded call would rewrite `@`-refs for runtimes whose resolver has no
  // documented `~` expansion at all.
  //
  // Passed the NORMALIZED prefix, not `pathPrefix`. The two word-boundary
  // replaces above emit the trailing-slash-free form, and the helper's regex is
  // anchored to the exact prefix string it is handed — so `restore(pathPrefix)`
  // fixes `@$HOME/.claude/x` and leaves a bare `@$HOME/.claude` broken. The
  // normalized form is a PREFIX of both, so one call covers both.
  if (runtime === 'claude') {
    content = restoreClaudeGlobalAtRefTilde(content, normalizedPathPrefix);
  }
  return content;
}

// ── End rewrite engine ────────────────────────────────────────────────────────

/**
 * Derive an agent's stem name from its source `.md` filename. Byte-identical
 * to the inline agent loop's `entry.name.replace(/\.md$/, '')` (bin/install.js)
 * — single-sourced here so the descriptor pipeline's per-agent resolution
 * context (`agentCtx.agentName`, ADR-1235 §1 / #2875 Part 2 row I3) can never
 * diverge from it. A filename with no trailing `.md` is returned unchanged
 * (the regex has nothing to match) — I3's boundary row.
 */
function deriveAgentName(fileName: string): string {
  return fileName.replace(/\.md$/, '');
}

/**
 * #443 — Inject `effort: <value>` into YAML frontmatter of a Claude .md agent
 * file in a newline-agnostic way (LF and CRLF source files are both handled).
 * Relocated verbatim from bin/install.js (#2875 Part 2) — see
 * `applyAgentFrontmatterExtensions` below for the orchestration that calls it.
 *
 * The function:
 *   - Detects the file's EOL (CRLF if the first `---` line ends with \r\n,
 *     otherwise LF).
 *   - Skips injection if an `effort:` key already exists in the frontmatter
 *     (idempotent).
 *   - Inserts `effort: <value>` immediately before the closing `---` delimiter,
 *     using the same EOL as the surrounding frontmatter so the output file
 *     stays EOL-consistent.
 *   - Returns the original content unchanged when no YAML frontmatter is found.
 */
function injectEffortFrontmatter(content: string, effortValue: string): string {
  const eol = /^---\r\n/.test(content) ? '\r\n' : '\n';
  const fmRe = /^---\r?\n([\s\S]*?)^---\r?$/m;
  const match = fmRe.exec(content);
  if (!match) return content; // no YAML frontmatter — leave unchanged

  const fmBody = match[1]; // content between the two `---` lines
  if (/^effort:/m.test(fmBody)) return content;

  const openLen = 3 + eol.length; // "---" + eol
  const closingStart = match.index + openLen + fmBody.length;

  const before = content.slice(0, closingStart);
  const after = content.slice(closingStart);
  return `${before}effort: ${effortValue}${eol}${after}`;
}

/**
 * #767 — Inject `disallowedTools: <value>` into the YAML frontmatter of a
 * Claude .md agent. Mirrors injectEffortFrontmatter: idempotent (skips if
 * disallowedTools: already present), inserts immediately before the closing
 * `---`. Claude-only — never call for other runtimes, which break on unknown
 * frontmatter keys. Relocated verbatim from bin/install.js (#2875 Part 2).
 */
function injectDisallowedToolsFrontmatter(content: string, disallowedValue: string): string {
  const eol = /^---\r\n/.test(content) ? '\r\n' : '\n';
  const fmRe = /^---\r?\n([\s\S]*?)^---\r?$/m;
  const match = fmRe.exec(content);
  if (!match) return content; // no YAML frontmatter — leave unchanged

  const fmBody = match[1]; // content between the two `---` lines
  if (/^disallowedTools:/m.test(fmBody)) return content;

  const openLen = 3 + eol.length; // "---" + eol
  const closingStart = match.index + openLen + fmBody.length;

  const before = content.slice(0, closingStart);
  const after = content.slice(closingStart);
  return `${before}disallowedTools: ${disallowedValue}${eol}${after}`;
}

// #767 — Read-only verifier/auditor agents get a Claude-Code disallowedTools deny-list.
// Group A (pure read-only) deny Write,Edit,MultiEdit. Group B report-writers Write one
// output file so they deny only Edit,MultiEdit. msd-nyquist-auditor is intentionally
// excluded (it legitimately uses Write AND Edit to create/patch test files). Relocated
// verbatim from bin/install.js (#2875 Part 2) — single source of truth for both the
// inline loop (which now requires this export) and the descriptor pipeline.
const READONLY_AGENT_DISALLOWED_TOOLS: Record<string, string> = {
  'msd-plan-checker': 'Write, Edit, MultiEdit',
  'msd-integration-checker': 'Write, Edit, MultiEdit',
  'msd-ui-checker': 'Write, Edit, MultiEdit',
  'msd-verifier': 'Edit, MultiEdit',
  'msd-doc-verifier': 'Edit, MultiEdit',
  'msd-eval-auditor': 'Edit, MultiEdit',
  'msd-ui-auditor': 'Edit, MultiEdit',
};

/**
 * Post-converter frontmatter-extensions step (#2875 Part 2 / ADR-1235 §1
 * follow-up). Driven by the runtime descriptor's
 * `hostBehaviors.agentFrontmatterExtensions` allow-list — Claude is its only
 * declared consumer today (`agentFrontmatterExtensions: ["effort"]`).
 * A runtime that does NOT declare the extension gets nothing injected (J3):
 * OpenCode rejects unknown frontmatter keys.
 *
 * Byte-identical to the inline agent loop's
 * `if ((_hostBehaviors(runtime).agentFrontmatterExtensions || []).includes('effort'))`
 * block (bin/install.js): both the effort injection AND the disallowedTools
 * injection are gated behind the SAME `'effort'` extension flag — there is no
 * separate `'disallowedTools'` extension key, mirroring the loop exactly.
 *
 * J2 (the trap row): when the resolved effort is `'inherit'`, NO `effort:`
 * key is written at all — the absence of the key IS the behavior (#3533).
 * Writing `effort: inherit` would be a regression that looks like success.
 *
 * @param content    agent .md content, already converter-transformed
 * @param runtime    canonical runtime ID
 * @param agentName  agent stem (from deriveAgentName), e.g. 'msd-planner'
 * @param targetDir  install root — resolves .planning/config.json + ~/.msd/defaults.json
 */
function applyAgentFrontmatterExtensions(
  content: string,
  { runtime, agentName, targetDir }: { runtime: string; agentName: string; targetDir?: string | null },
): string {
  const extensions = (_hostBehaviors(runtime).agentFrontmatterExtensions as string[] | undefined) || [];
  if (!extensions.includes('effort')) return content;

  let result = content;
  const effortCfg = readMsdEffectiveEffortConfig(targetDir ?? null);
  const universalEffort = resolveInstallTimeEffort(effortCfg, agentName);
  // #3533 (10d): 'inherit' means the effort: key must NOT exist — Claude Code
  // then follows the session effort. The canonical source agents carry no
  // effort key, so skipping injection is the whole job.
  if (universalEffort !== 'inherit') {
    const renderedEffort = _getMsdEffortCatalog().renderEffortForRuntime(runtime, universalEffort).value;
    // #3007: `value` is `string | null` — a rejected/unrenderable level (e.g.
    // 'ultra', or a catalog with no advertised level at or above the request)
    // renders null. Same posture as the 'inherit' case above: omit the key
    // entirely rather than writing a literal `effort: null`, so the host
    // falls back to its own default instead of failing to parse.
    if (renderedEffort !== null) {
      result = injectEffortFrontmatter(result, renderedEffort);
    }
  }
  const disallowedTools = READONLY_AGENT_DISALLOWED_TOOLS[agentName];
  if (disallowedTools) result = injectDisallowedToolsFrontmatter(result, disallowedTools);
  return result;
}

/**
 * Apply Co-Authored-By attribution policy to file content.
 *   - null      -> remove the Co-Authored-By line and its preceding blank line
 *   - undefined -> leave content unchanged
 *   - string    -> replace the value ($ escaped to block backreference injection)
 *
 * Pure content transform, relocated from bin/install.js per ADR-1508
 * (epic #1507, #1510 Phase 1). NOTE: getCommitAttribution stays in the
 * installer — it is impure install-time config I/O (reads runtime
 * settings.json, uses the install-time config-dir + cache), not a content
 * transform, so it does not belong behind this content-conversion seam.
 */
function processAttribution(
  content: string,
  attribution: string | null | undefined,
): string {
  if (attribution === null) {
    // Remove Co-Authored-By lines and the preceding blank line
    return content.replace(/(\r?\n){2}Co-Authored-By:.*$/gim, '');
  }
  if (attribution === undefined) {
    return content;
  }
  // Replace with custom attribution (escape $ to prevent backreference injection)
  const safeAttribution = attribution.replace(/\$/g, '$$$$');
  return content.replace(/Co-Authored-By:.*$/gim, `Co-Authored-By: ${safeAttribution}`);
}

export = {
  processAttribution,
  appendAgentTools,
  // #2103: public accessor for hostBehaviors.agentFileExtension, exported so
  // surface.cts's _syncMsdDir can derive any agent-file rename from the SAME
  // descriptor read as install-engine.cts.
  agentFileExtensionFor,
  yamlIdentifier,
  yamlQuote,
  toSingleLine,
  extractFrontmatterAndBody,
  extractFrontmatterField,
  skillFrontmatterName,
  convertClaudeToAntigravityContent,
  convertClaudeCommandToAntigravitySkill,
  convertClaudeCommandToClaudeSkill,
  // #2873 (4b): pure, scope-free transform — applied by the one call site
  // that knows install scope (skillsKind's stage() in
  // runtime-artifact-layout.cts), never inside convertClaudeCommandToClaudeSkill
  // itself.
  resolveSpecRootReference,
  convertClaudeToCursorMarkdown,
  convertClaudeCommandToCursorSkill,
  // #2931: single-sourced brand-swap helper (was duplicated verbatim in
  // bin/install.js — the exact drift class this PR exists to reduce). Used
  // internally by convertClaudeToCursorMarkdown above and bound from here by
  // the remaining bin/install.js converters that still brand-swap inline.
  applyClaudeCodeBrandSwap,
  convertSlashCommandsToCodexSkillMentions,
  getCodexSkillAdapterHeader,
  convertClaudeToCodexMarkdown,
  convertClaudeCommandToCodexSkill,
  neutralizeAgentReferences,
  convertClaudeCommandToOpencodeSkill,
  filterRuntimeNotesForTarget,
  // #2087 — opencode command-frontmatter converter, exported so the
  // layout-driven `convertedCommandsKind` can resolve it by name (routes the
  // opencode command install through the engine instead of the bespoke path).
  convertClaudeToOpencodeFrontmatter,
  _decodeToolScalar: decodeToolScalar,
  _splitToolScalars: splitToolScalars,
  readMsdCommandNames,
  transformContentToHyphen,
  // #1383: version resolver (exported for regression test of the Codex
  // missing-package.json crash + the VERSION-file source of truth).
  resolveVersionFrom,
  // #1182: agent converters + tool-name table dependency closure
  claudeToAntigravityTools,
  convertAntigravityToolName,
  convertClaudeAgentToAntigravityAgent,
  convertClaudeAgentToCursorAgent,
  convertClaudeAgentToCodexAgent,
  // #3384: ZCode agents are Claude-shaped but its dispatcher treats mcp__*
  // tools grants as required MCP servers — registered by name for the same
  // conversionExports[converterName] dispatch, resolved from
  // capabilities/zcode/capability.json's agents kind.
  convertClaudeAgentToZcodeAgent,
  // #1511 ADR-1508 Phase 2: rewrite engine deep seam
  // Low-level walkers (pathPrefix + attribution pre-resolved by caller):
  applyRuntimeContentRewritesInPlace,
  applyRuntimeContentRewritesForCommandsInPlace,
  // High-level wrappers (derive pathPrefix + attribution from opts):
  rewriteStagedSkillBodies,
  rewriteStagedCommandBodies,
  // ADR-1235 §1: descriptor-driven agent cross-cutting
  applyAgentPathRewrites,
  normalizeAgentBodyForRuntime,
  // #2875 Part 2: descriptor-driven agent frontmatter-extensions step + its
  // single-sourced building blocks (also required back by bin/install.js so
  // the inline loop and the descriptor pipeline resolve through the SAME
  // code — no drift between the two byte-parity-gated pipelines).
  deriveAgentName,
  injectEffortFrontmatter,
  injectDisallowedToolsFrontmatter,
  READONLY_AGENT_DISALLOWED_TOOLS,
  applyAgentFrontmatterExtensions,
  _computePathPrefix: computePathPrefix,
  _withShellDefaultsPreserved: withShellDefaultsPreserved,
  _isRelativePathPrefix: isRelativePathPrefix,
  _relativeIncludesEnabled: relativeIncludesEnabled,
  _projectRelativePrefix: projectRelativePrefix,
  _projectRelativePrefixFromProjectRoot: projectRelativePrefixFromProjectRoot,
  _localIncludeDirName: localIncludeDirName,
  _restoreClaudeGlobalAtRefTilde: restoreClaudeGlobalAtRefTilde,
  _applyRuntimeRewrites,
  _stampNonClaudeRuntimeDefaults,
  // #2652: registry-resolved dispatch isolation, mirroring routeDispatchIsolation
  _negotiatedDispatchIsolation,
  // #1521: canonical non-Claude runtime list for test files and tooling
  NON_CLAUDE_RUNTIMES,
};
