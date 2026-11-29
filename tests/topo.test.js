// node --test: the topological sort widget (Kahn and DFS), step by step,
// cycles, and the common mistakes (variants) it can replay.
import { test } from 'node:test';
import assert from 'node:assert/strict';

import { runOps } from '../notes-to-study-page/lib/core.js';
import * as topo from '../notes-to-study-page/widgets/topo.js';

const arrows = (...list) => list.map((arg) => ({ op: 'add_edge', arg }));
const steps = (count) => Array.from({ length: count }, () => ({ op: 'step' }));
const run = (ops, variant = null) => runOps(topo, ops, variant);
const last = (list) => list.at(-1);
const results = (list) => list.map((s) => s.error ?? s.result);

// Getting dressed: the shirt before the tie, the belt before the jacket...
const DRESS = arrows('shirt-tie', 'tie-jacket', 'pants-shoes', 'pants-belt', 'belt-jacket');
// C must come before B, but A points to both.
const SHORTCUT = arrows('A-B', 'A-C', 'C-B');

test('kahn: takes nodes nothing points to, removing their arrows as it goes', () => {
  const list = run([...DRESS, { op: 'kahn' }, ...steps(7)]);
  assert.deepEqual(results(list.slice(5)), [
    'nothing points to shirt, pants, so the queue starts with them',
    'took shirt; queued tie',
    'took pants; queued shoes, belt',
    'took tie',
    'took shoes',
    'took belt; queued jacket',
    'took jacket',
    'finished: shirt, pants, tie, shoes, belt, jacket',
  ]);
});

test('kahn: a cycle leaves nodes behind', () => {
  const list = run([...arrows('A-B', 'B-C', 'C-B', 'C-D'), { op: 'kahn' }, ...steps(2)]);
  assert.equal(last(list).error, 'stuck: B, C, D still have arrows coming in, so the graph has a cycle');
  assert.equal(last(run([...arrows('A-B', 'B-A'), { op: 'kahn' }])).error, 'every node has an arrow coming in, so the graph has a cycle');
});

test('kahn variant enqueue_too_early puts B before C even though C-B', () => {
  const ops = [...SHORTCUT, { op: 'kahn' }, ...steps(4)];
  assert.equal(last(run(ops)).result, 'finished: A, C, B');
  const wrong = run(ops, 'enqueue_too_early');
  assert.equal(wrong[4].result, 'took A; queued B, C');
  assert.equal(last(wrong).error, 'finished: A, B, C, but C→B points backwards');
});

test('dfs: a node goes at the front of the order when it finishes', () => {
  const list = run([...DRESS, { op: 'dfs' }, ...steps(13)]);
  assert.deepEqual(results(list.slice(6, 9)), ['start at shirt', 'go from shirt to tie', 'go from tie to jacket']);
  assert.equal(list[9].result, 'finished jacket, so it goes at the front: jacket');
  assert.equal(last(list).result, 'finished: pants, belt, shoes, shirt, tie, jacket');
});

test('dfs: an arrow back to an unfinished node is a cycle', () => {
  const list = run([...arrows('A-B', 'B-C', 'C-A'), { op: 'dfs' }, ...steps(4)]);
  assert.equal(last(list).error, "found a cycle: C points back to A, which hasn't finished yet");
});

test('dfs variant dfs_discovery_order writes nodes down too early', () => {
  const list = run([...DRESS, { op: 'dfs' }, ...steps(13)], 'dfs_discovery_order');
  assert.equal(list[6].result, 'start at shirt and write it down');
  assert.equal(last(list).error, 'finished: shirt, tie, jacket, pants, shoes, belt, but belt→jacket points backwards');
});

test('topo: add_node adds a node with no arrows; repeats and self-arrows are reported', () => {
  const { state } = last(run([{ op: 'add_node', arg: 'X' }, ...arrows('A-B')]));
  assert.deepEqual(state.nodes, ['X', 'A', 'B']);
  assert.deepEqual(state.out, { X: [], A: ['B'], B: [] });
  assert.equal(last(run([{ op: 'add_node', arg: 'X' }, { op: 'add_node', arg: 'X' }])).error, 'X is already there');
  assert.equal(last(run(arrows('A-B', 'A-B'))).error, 'A-B is already there');
  assert.equal(last(run(arrows('A-A'))).error, "a node can't point to itself (that's already a cycle)");
  assert.equal(last(run([{ op: 'step' }])).error, 'start kahn or dfs first');
  assert.equal(last(run([{ op: 'kahn' }])).error, 'add some nodes first');
  assert.ok(run(arrows('B-A')).at(-1).state.out.B.includes('A'), 'B-A is allowed: arrows have a direction');
  assert.throws(() => run([{ op: 'add_node', arg: 'A-B' }]), TypeError);
  assert.throws(() => run(arrows('A')), TypeError);
});

test('topo: view draws arrows left to right with in-degrees during kahn', () => {
  const view = topo.view(run([...SHORTCUT, { op: 'kahn' }, ...steps(1)]).at(-1).state);
  assert.equal(view.directed, true);
  const byId = Object.fromEntries(view.nodes.map((n) => [n.id, n]));
  assert.ok(byId.A.x < byId.C.x && byId.C.x < byId.B.x, 'A, then C, then B (B waits for C)');
  assert.deepEqual([byId.A.note, byId.B.note, byId.C.note], [undefined, 'in 1', 'in 0']);
  assert.deepEqual([byId.A.mark, byId.B.mark, byId.C.mark], ['current', null, 'frontier']);
  assert.deepEqual(view.edges.map((e) => `${e.from}>${e.to} ${e.mark ?? ''}`.trim()), ['A>B done', 'A>C done', 'C>B']);
});

test('topo: view shows the DFS stack and the edges DFS followed', () => {
  const view = topo.view(run([...SHORTCUT, { op: 'dfs' }, ...steps(2)]).at(-1).state);
  assert.deepEqual(view.panels[0].items, ['B', 'A'], 'stack, top first');
  assert.deepEqual(view.edges.map((e) => e.mark ?? null), ['path', null, null]);
});

test('topo: apply never changes the state it was given', () => {
  const freeze = (value) => {
    if (value && typeof value === 'object') { Object.values(value).forEach(freeze); Object.freeze(value); }
    return value;
  };
  for (const start of [{ op: 'kahn' }, { op: 'dfs' }]) {
    for (const variant of [null, ...topo.variants]) {
      const before = freeze(last(run([...DRESS, start, ...steps(3)], variant)).state);
      const copy = JSON.stringify(before);
      topo.apply(before, 'step', undefined, variant);
      assert.equal(JSON.stringify(before), copy);
    }
  }
});
