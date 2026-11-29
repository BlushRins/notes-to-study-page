// node --test: the heap and AVL widgets, step by step, plus the common
// mistakes (variants) each one can replay.
import { test } from 'node:test';
import assert from 'node:assert/strict';

import { runOps } from '../notes-to-study-page/lib/core.js';
import * as heap from '../notes-to-study-page/widgets/heap.js';
import * as avl from '../notes-to-study-page/widgets/avl.js';

const last = (steps) => steps.at(-1);
const ins = (v) => ({ op: 'insert', arg: v });
const step = { op: 'step' };

// ---------------------------------------------------------------- heap

test('heap: a smaller value sifts up one swap per step', () => {
  const steps = runOps(heap, [ins(5), ins(3), step, ins(8), step, ins(1), step, step]);
  assert.equal(steps[2].result, 'swapped 3 and 5');
  assert.deepEqual(steps[2].state.items, [3, 5]);
  assert.equal(steps[4].result, '8 is in place');
  assert.equal(steps[6].result, 'swapped 1 and 5');
  assert.deepEqual(steps[6].state.items, [3, 1, 8, 5]);
  assert.deepEqual(last(steps).state.items, [1, 3, 8, 5]);
  assert.equal(last(steps).state.fix, null, 'finished at the top');
});

test('heap: extract takes the top, moves the last value up, then sifts it down', () => {
  const steps = runOps(heap, [ins(1), ins(3), ins(8), ins(5), { op: 'extract' }, step]);
  assert.equal(steps[4].result, 'removed 1');
  assert.deepEqual(steps[4].state.items, [5, 3, 8]);
  assert.equal(last(steps).result, 'swapped 5 and 3', 'swaps with the smaller child');
  assert.deepEqual(last(steps).state.items, [3, 5, 8]);
});

test('heap: a new insert first finishes the fix-up in progress', () => {
  const { state } = last(runOps(heap, [ins(5), ins(3), ins(4)]));
  assert.deepEqual(state.items, [3, 5, 4]);
  assert.deepEqual(state.fix, { dir: 'up', at: 2 });
});

test('heap: order(max) builds a max-heap', () => {
  const steps = runOps(heap, [{ op: 'order', arg: 'max' }, ins(1), ins(5), step]);
  assert.equal(steps[0].result, 'max-heap');
  assert.deepEqual(last(steps).state.items, [5, 1]);
});

test('heap: order can only be chosen while the heap is empty', () => {
  assert.equal(last(runOps(heap, [ins(1), { op: 'order', arg: 'max' }])).error, 'choose min or max before adding values');
});

test('heap: extract from an empty heap and stepping with nothing to fix are reported', () => {
  assert.equal(last(runOps(heap, [{ op: 'extract' }])).error, 'the heap is empty');
  assert.equal(last(runOps(heap, [ins(4), step])).result, 'already in heap order');
});

test('heap variant swap_with_wrong_child breaks heap order', () => {
  // After extract, 9 sits on top and both children (3 and 4) are smaller.
  const ops = [ins(1), ins(3), ins(4), ins(9), { op: 'extract' }, step];
  assert.deepEqual(last(runOps(heap, ops)).state.items, [3, 9, 4]);
  const wrong = last(runOps(heap, ops, 'swap_with_wrong_child'));
  assert.equal(wrong.result, 'swapped 9 and 4');
  assert.deepEqual(wrong.state.items, [4, 3, 9], '3 is now below 4 in a min-heap');
});

test('heap variant extract_takes_last removes the wrong value', () => {
  const wrong = last(runOps(heap, [ins(1), ins(3), ins(8), { op: 'extract' }], 'extract_takes_last'));
  assert.equal(wrong.result, 'removed 8');
  assert.deepEqual(wrong.state.items, [1, 3]);
});

test('heap: view draws the tree by array position and shows the array', () => {
  const view = heap.view(last(runOps(heap, [ins(1), ins(3), ins(8), ins(5)])).state);
  assert.deepEqual(view.nodes.map((n) => n.label), ['1', '3', '8', '5']);
  assert.deepEqual(view.edges, [{ from: 'i0', to: 'i1' }, { from: 'i0', to: 'i2' }, { from: 'i1', to: 'i3' }]);
  assert.deepEqual(view.panels[0].rows, [['value', '1', '3', '8', '5']]);
  assert.equal(view.nodes[3].mark, 'current', 'the value waiting to sift up');
  assert.ok(view.nodes[1].x < view.nodes[2].x && view.nodes[0].y < view.nodes[1].y);
});

test('heap: bad arguments are bugs, not student mistakes', () => {
  assert.throws(() => runOps(heap, [{ op: 'order', arg: 'big' }]), TypeError);
  assert.throws(() => runOps(heap, [{ op: 'insert', arg: '5' }]), TypeError);
});

// ----------------------------------------------------------------- avl

const tree = (ops, variant = null) => runOps(avl, ops, variant);

test('avl: LL case is fixed by a right rotation', () => {
  const steps = tree([ins(30), ins(20), ins(10), step]);
  assert.equal(avl.balance(steps[2].state.root), 2, '30 is left-heavy before the fix');
  assert.equal(last(steps).result, 'right rotation at 30 (LL case)');
  assert.equal(last(steps).state.root.v, 20);
});

test('avl: RR case is fixed by a left rotation', () => {
  const steps = tree([ins(10), ins(20), ins(30), step]);
  assert.equal(last(steps).result, 'left rotation at 10 (RR case)');
  assert.equal(last(steps).state.root.v, 20);
});

test('avl: LR and RL cases need two rotations', () => {
  const lr = last(tree([ins(30), ins(10), ins(20), step]));
  assert.equal(lr.result, 'left rotation at 10, then right rotation at 30 (LR case)');
  assert.deepEqual([lr.state.root.v, lr.state.root.l.v, lr.state.root.r.v], [20, 10, 30]);
  const rl = last(tree([ins(10), ins(30), ins(20), step]));
  assert.equal(rl.result, 'right rotation at 30, then left rotation at 10 (RL case)');
  assert.equal(rl.state.root.v, 20);
});

test('avl: stepping a balanced tree and duplicate inserts are reported', () => {
  assert.equal(last(tree([ins(2), ins(1), step])).result, 'the tree is balanced');
  assert.equal(last(tree([ins(2), ins(2)])).error, '2 is already in the tree');
});

test('avl: a new insert first finishes rebalancing', () => {
  const { state } = last(tree([ins(30), ins(20), ins(10), ins(40)]));
  assert.equal(state.root.v, 20);
  assert.equal(state.root.r.r.v, 40);
});

test('avl variant rotate_wrong_way gets stuck on the LL case', () => {
  const wrong = last(tree([ins(30), ins(20), ins(10), step], 'rotate_wrong_way'));
  assert.equal(wrong.result, "can't rotate left at 30: no child on that side");
  assert.equal(wrong.state.root.v, 30, 'nothing changed');
});

test('avl variant single_rotation_for_zigzag leaves the tree unbalanced', () => {
  const wrong = last(tree([ins(30), ins(10), ins(20), step], 'single_rotation_for_zigzag'));
  assert.equal(wrong.result, 'right rotation at 30 (LR case)');
  assert.equal(wrong.state.root.v, 10);
  assert.equal(Math.abs(avl.balance(wrong.state.root)), 2, 'still unbalanced, now the other way');
  const after = last(tree([ins(30), ins(10), ins(20), ins(5)], 'single_rotation_for_zigzag'));
  assert.ok(after.state.root !== null, 'the next insert still finishes instead of looping forever');
});

test('avl: view shows balance factors and marks the unbalanced node', () => {
  const view = avl.view(tree([ins(30), ins(20), ins(10)]).at(-1).state);
  const byId = Object.fromEntries(view.nodes.map((n) => [n.id, n]));
  assert.deepEqual([byId['30'].note, byId['20'].note, byId['10'].note], ['+2', '+1', '0']);
  assert.equal(byId['30'].mark, 'frontier');
  assert.equal(byId['10'].mark, 'current');
  assert.match(view.summary, /unbalanced at 30/);
});
