process.env.MSD_TEST_MODE = '1';

const { test, describe } = require('node:test');
const assert = require('node:assert/strict');
const { resolveDispatchType } = require('../msd-core/bin/lib/host-integration.cjs');

describe('resolveDispatchType (pure function, #2508 Phase 4 Option A)', () => {
  describe('named-dispatch runtimes (namedDispatch: true)', () => {
    test('returns the requested msd-* name unchanged', () => {
      assert.equal(resolveDispatchType('msd-planner', { namedDispatch: true }), 'msd-planner');
      assert.equal(resolveDispatchType('msd-executor', { namedDispatch: true }), 'msd-executor');
      assert.equal(resolveDispatchType('msd-debugger', { namedDispatch: true }), 'msd-debugger');
    });

    test('returns generic names unchanged', () => {
      assert.equal(resolveDispatchType('general-purpose', { namedDispatch: true }), 'general-purpose');
    });
  });

  describe('built-in-only runtimes (namedDispatch: false, e.g. hosts with only built-in agents)', () => {
    test('maps -planner / -roadmapper / -selector / -spec suffixes to plan', () => {
      assert.equal(resolveDispatchType('msd-planner', { namedDispatch: false }), 'plan');
      assert.equal(resolveDispatchType('msd-roadmapper', { namedDispatch: false }), 'plan');
      assert.equal(resolveDispatchType('msd-framework-selector', { namedDispatch: false }), 'plan');
    });

    test('maps read-only investigation suffixes to explore', () => {
      assert.equal(resolveDispatchType('msd-researcher', { namedDispatch: false }), 'explore');
      assert.equal(resolveDispatchType('msd-codebase-mapper', { namedDispatch: false }), 'explore');
      assert.equal(resolveDispatchType('msd-plan-checker', { namedDispatch: false }), 'explore');
      assert.equal(resolveDispatchType('msd-verifier', { namedDispatch: false }), 'explore');
      assert.equal(resolveDispatchType('msd-security-auditor', { namedDispatch: false }), 'explore');
      assert.equal(resolveDispatchType('msd-code-reviewer', { namedDispatch: false }), 'explore');
    });

    test('maps writer/fixer/executor/debugger suffixes to coder (default)', () => {
      assert.equal(resolveDispatchType('msd-executor', { namedDispatch: false }), 'coder');
      assert.equal(resolveDispatchType('msd-code-fixer', { namedDispatch: false }), 'coder');
      assert.equal(resolveDispatchType('msd-doc-writer', { namedDispatch: false }), 'coder');
      assert.equal(resolveDispatchType('msd-debugger', { namedDispatch: false }), 'coder');
      assert.equal(resolveDispatchType('msd-debug-session-manager', { namedDispatch: false }), 'coder');
    });

    test('maps generic names to coder', () => {
      assert.equal(resolveDispatchType('general-purpose', { namedDispatch: false }), 'coder');
      assert.equal(resolveDispatchType('general', { namedDispatch: false }), 'coder');
      assert.equal(resolveDispatchType('sonnet', { namedDispatch: false }), 'coder');
    });
  });

  describe('fail-closed / edge cases', () => {
    test('null/undefined dispatch degrades to named-dispatch (returns requested as-is)', () => {
      // Per the comment in host-integration.cts: unknown dispatch shape ⇒
      // return the requested name unchanged (named-dispatch is the MSD default).
      assert.equal(resolveDispatchType('msd-planner', null), 'msd-planner');
      assert.equal(resolveDispatchType('msd-planner', undefined), 'msd-planner');
      assert.equal(resolveDispatchType('msd-planner', {}), 'msd-planner');
    });

    test('empty / non-string requested defaults to coder', () => {
      assert.equal(resolveDispatchType('', { namedDispatch: false }), 'coder');
      assert.equal(resolveDispatchType(undefined, { namedDispatch: false }), 'coder');
      assert.equal(resolveDispatchType(null, { namedDispatch: false }), 'coder');
      assert.equal(resolveDispatchType(42, { namedDispatch: false }), 'coder');
    });

    test('dispatch object without namedDispatch key degrades to named-dispatch', () => {
      // A dispatch with other axes but no namedDispatch is treated as
      // named-dispatch-capable (the safe default — preserves field behavior).
      assert.equal(
        resolveDispatchType('msd-planner', { nested: true, maxDepth: 5 }),
        'msd-planner',
      );
    });
  });
});
