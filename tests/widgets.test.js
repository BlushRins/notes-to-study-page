// node --test: every widget module agrees with its JSON manifest, and the
// stack widget behaves correctly, including its mistake variants.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

import { runOps } from '../notes-to-study-page/lib/core.js';
import * as stack from '../notes-to-study-page/widgets/stack.js';

const widgetsDir = fileURLToPath(new URL('../notes-to-study-page/widgets/', import.meta.url));
const ARG_KINDS = new Set(['int', 'label', 'edge', 'weighted_edge', 'none']);
const ANSWER_KINDS = new Set(['value', 'value_or_empty']);

for (const file of readdirSync(widgetsDir).filter((f) => f.endsWith('.json'))) {
  test(`manifest ${file} matches its module`, async () => {
    const manifest = JSON.parse(readFileSync(path.join(widgetsDir, file), 'utf8'));
    const widget = await import(new URL(`../notes-to-study-page/widgets/${manifest.id}.js`, import.meta.url));

    assert.equal(path.basename(file, '.json'), manifest.id, 'file name must equal the widget id');
    assert.equal(widget.id, manifest.id);
    for (const fn of ['initial', 'apply', 'view']) {
      assert.equal(typeof widget[fn], 'function', `widget must export ${fn}()`);
    }
    assert.ok(['column', 'row', 'nodes'].includes(widget.view(widget.initial()).layout), 'view layout');
    assert.deepEqual([...widget.ops].sort(), Object.keys(manifest.ops).sort(), 'ops must match');
    assert.deepEqual([...widget.variants].sort(), Object.keys(manifest.variants).sort(), 'variants must match');
    assert.ok(Object.hasOwn(manifest.ops, manifest.insert_op), 'insert_op must be one of the ops');
    assert.ok(['int', 'label'].includes(manifest.ops[manifest.insert_op].arg), 'tap-to-insert needs an op that takes a value');
    assert.ok(manifest.input.hint.trim() && manifest.input.default.trim(), 'free-play input needs a hint and a default');

    for (const [name, spec] of Object.entries(manifest.ops)) {
      assert.ok(ARG_KINDS.has(spec.arg), `${name}: unknown arg kind ${spec.arg}`);
      if (spec.choices) assert.equal(spec.arg, 'label', `${name}: choices need a label argument`);
      if (spec.question === null) continue; // no predict question for this op
      assert.ok(spec.question.text.trim(), `${name}: question text`);
      assert.ok(ANSWER_KINDS.has(spec.question.answer), `${name}: unknown answer kind`);
    }
    for (const [name, spec] of Object.entries(manifest.variants)) {
      assert.ok(spec.claim.trim(), `${name}: claim text`);
    }
  });
}

const items = (steps) => steps.map((s) => s.state.items);

test('stack: push and pop are last in, first out', () => {
  const steps = runOps(stack, [
    { op: 'push', arg: 3 },
    { op: 'push', arg: 7 },
    { op: 'push', arg: 9 },
    { op: 'pop' },
    { op: 'pop' },
  ]);
  assert.deepEqual(items(steps), [[3], [3, 7], [3, 7, 9], [3, 7], [3]]);
  assert.deepEqual(steps.slice(3).map((s) => s.result), [9, 7]);
});

test('stack: peek returns the top and leaves the stack unchanged', () => {
  const steps = runOps(stack, [{ op: 'push', arg: 3 }, { op: 'push', arg: 7 }, { op: 'peek' }]);
  assert.equal(steps[2].result, 7);
  assert.deepEqual(steps[2].state.items, [3, 7]);
});

test('stack: pop and peek on an empty stack are underflow, state unchanged', () => {
  for (const op of ['pop', 'peek']) {
    const [step] = runOps(stack, [{ op }]);
    assert.equal(step.error, 'underflow', op);
    assert.deepEqual(step.state.items, [], op);
    assert.equal(step.result, undefined, op);
  }
});

test('stack: push needs a whole number', () => {
  assert.throws(() => runOps(stack, [{ op: 'push', arg: 'x' }]), TypeError);
  assert.throws(() => runOps(stack, [{ op: 'push' }]), TypeError);
});

test('stack: unknown op is a bug', () => {
  assert.throws(() => runOps(stack, [{ op: 'enqueue', arg: 1 }]), RangeError);
});

test('stack variant peek_removes_top: peek acts like pop', () => {
  const steps = runOps(stack, [{ op: 'push', arg: 3 }, { op: 'push', arg: 7 }, { op: 'peek' }], 'peek_removes_top');
  assert.equal(steps[2].result, 7);
  assert.deepEqual(steps[2].state.items, [3]);
});

test('stack variant pop_removes_bottom: pop takes the first item in', () => {
  const steps = runOps(stack, [{ op: 'push', arg: 3 }, { op: 'push', arg: 7 }, { op: 'pop' }], 'pop_removes_bottom');
  assert.equal(steps[2].result, 3);
  assert.deepEqual(steps[2].state.items, [7]);
});

test('stack variants still underflow on an empty stack', () => {
  for (const variant of stack.variants) {
    for (const op of ['pop', 'peek']) {
      assert.equal(runOps(stack, [{ op }], variant)[0].error, 'underflow', `${variant} ${op}`);
    }
  }
});

test('stack: view lists cells top first', () => {
  assert.deepEqual(stack.view({ items: [3, 7, 9] }), { layout: 'column', cells: ['9', '7', '3'], topLabel: 'top' });
  assert.deepEqual(stack.view(stack.initial()).cells, []);
});

test('stack: apply never changes the state it was given', () => {
  const state = Object.freeze({ items: Object.freeze([3, 7]) });
  for (const op of ['pop', 'peek']) {
    for (const variant of [null, ...stack.variants]) {
      stack.apply(state, op, undefined, variant);
    }
  }
  stack.apply(state, 'push', 9);
  assert.deepEqual(state.items, [3, 7]);
});
