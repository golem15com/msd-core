'use strict';
/**
 * Tests for the state IO seam (ADR-1239 Phase C-1, AC4 / #1680).
 * Pins: filesystem (today's behavior) + fail-closed non-filesystem seams +
 * host-backend binding + construction gating.
 */

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { createStateIO } = require('../msd-core/bin/lib/state-io.cjs');
const { createTempDir, cleanup } = require('./helpers.cjs');

test('filesystem stateIO: read/write delegate to fs within root', () => {
  const dir = createTempDir();
  try {
    const io = createStateIO({ io: 'filesystem' }, { root: dir });
    assert.strictEqual(io.io, 'filesystem');
    const file = path.join(dir, 'STATE.md');
    io.write(file, '# State\n');
    assert.strictEqual(io.read(file), '# State\n');
    assert.strictEqual(fs.readFileSync(file, 'utf-8'), '# State\n', 'must write through to real fs');
  } finally {
    cleanup(dir);
  }
});

test('filesystem stateIO: requires an absolute options.root (CVE-2026-150804)', () => {
  assert.throws(() => createStateIO({ io: 'filesystem' }), TypeError, 'missing options.root must throw');
  assert.throws(() => createStateIO({ io: 'filesystem' }, {}), TypeError, 'undefined root must throw');
  assert.throws(() => createStateIO({ io: 'filesystem' }, { root: '' }), TypeError, 'empty root must throw');
  assert.throws(() => createStateIO({ io: 'filesystem' }, { root: '.planning' }), TypeError, 'relative root must throw');
});

test('filesystem stateIO: rejects relative paths, traversal, sibling prefix, escaping symlinks, and dangling symlinks (CVE-2026-150804)', () => {
  const dir = createTempDir();
  const root = path.join(dir, '.planning');
  const sibling = path.join(dir, '.planning-evil');
  fs.mkdirSync(root, { recursive: true });
  fs.mkdirSync(sibling, { recursive: true });
  const outsideFile = path.join(dir, 'secret.txt');
  const siblingFile = path.join(sibling, 'secret.txt');
  fs.writeFileSync(outsideFile, 'TOP_SECRET', 'utf-8');
  fs.writeFileSync(siblingFile, 'SIBLING_SECRET', 'utf-8');

  const escapingLink = path.join(root, 'escape-link.md');
  const danglingLink = path.join(root, 'dangling-link.md');
  fs.symlinkSync(outsideFile, escapingLink);
  fs.symlinkSync(path.join(dir, 'does-not-exist.txt'), danglingLink);

  const io = createStateIO({ io: 'filesystem' }, { root });
  try {
    // Relative path
    assert.throws(() => io.read('STATE.md'), /absolute path/i);
    assert.throws(() => io.write('STATE.md', 'x'), /absolute path/i);

    // Parent traversal
    const traversal = path.join(root, '..', 'secret.txt');
    assert.throws(() => io.read(traversal), /validation failed|escapes/i);
    assert.throws(() => io.write(traversal, 'pwned'), /validation failed|escapes/i);
    assert.strictEqual(fs.readFileSync(outsideFile, 'utf-8'), 'TOP_SECRET');

    // Absolute path outside root
    assert.throws(() => io.read(outsideFile), /validation failed|escapes/i);
    assert.throws(() => io.write(outsideFile, 'pwned'), /validation failed|escapes/i);

    // Sibling prefix bypass attempt
    assert.throws(() => io.read(siblingFile), /validation failed|escapes/i);
    assert.throws(() => io.write(siblingFile, 'pwned'), /validation failed|escapes/i);

    // Symlink pointing outside root
    assert.throws(() => io.read(escapingLink), /validation failed|escapes/i);
    assert.throws(() => io.write(escapingLink, 'pwned'), /validation failed|escapes/i);
    assert.strictEqual(fs.readFileSync(outsideFile, 'utf-8'), 'TOP_SECRET');

    // Dangling symlink
    assert.throws(() => io.read(danglingLink), /validation failed|symbolic link/i);
    assert.throws(() => io.write(danglingLink, 'pwned'), /validation failed|symbolic link/i);
  } finally {
    cleanup(dir);
  }
});

test('sandboxed-storage stateIO: fail-closed until a host backend is bound', () => {
  const io = createStateIO({ io: 'sandboxed-storage' });
  assert.strictEqual(io.io, 'sandboxed-storage');
  assert.throws(() => io.read('/x'), /no host backend bound/, 'read must fail closed when unbound');
  assert.throws(() => io.write('/x', 'y'), /no host backend bound/, 'write must fail closed when unbound');
});

test('session-log-append stateIO: fail-closed until a host backend is bound', () => {
  const io = createStateIO({ io: 'session-log-append' });
  assert.throws(() => io.read('/x'), /no host backend bound/);
});

test('non-filesystem stateIO: host backend is used when bound', () => {
  const calls = [];
  const io = createStateIO(
    { io: 'sandboxed-storage' },
    { backend: {
      read: (p) => { calls.push(['read', p]); return 'BACKEND:' + p; },
      write: (p, c) => { calls.push(['write', p, c]); },
    } },
  );
  assert.strictEqual(io.read('/state/log'), 'BACKEND:/state/log');
  io.write('/state/log', 'entry');
  assert.deepStrictEqual(calls, [['read', '/state/log'], ['write', '/state/log', 'entry']]);
});

test('createStateIO: invalid io throws (fail-closed construction)', () => {
  for (const bad of ['memory', '', null, undefined, 2]) {
    assert.throws(() => createStateIO({ io: bad }), TypeError, `io=${JSON.stringify(bad)} must throw`);
  }
});
