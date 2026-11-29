// node --test: the weighted graph widget (Dijkstra, Prim, Kruskal), step by
// step, plus the common mistakes (variants) each one can replay.
import { test } from 'node:test';
import assert from 'node:assert/strict';

import { runOps } from '../notes-to-study-page/lib/core.js';
import * as weighted from '../notes-to-study-page/widgets/weighted.js';

const edges = (...list) => list.map((arg) => ({ op: 'add_edge', arg }));
const steps = (count) => Array.from({ length: count }, () => ({ op: 'step' }));
const run = (ops, variant = null) => runOps(weighted, ops, variant);
const last = (list) => list.at(-1);
const results = (list) => list.map((s) => s.error ?? s.result);

// A-C-B is shorter than A-B, and A-C-B-D is shorter than A-C-D.
const PATHS = edges('A-B:4', 'A-C:1', 'C-B:2', 'B-D:1', 'C-D:5');
// The cheapest spanning tree is A-B, C-D, A-C (total 6).
const TREE = edges('A-B:1', 'B-C:4', 'A-C:3', 'C-D:2', 'B-D:5');

// ------------------------------------------------------------ dijkstra

test('dijkstra: visits the closest node and lowers distances when a shorter way shows up', () => {
  const list = run([...PATHS, { op: 'dijkstra', arg: 'A' }, ...steps(5)]);
  assert.deepEqual(results(list.slice(5)), [
    'A starts at 0; every other node starts at ∞',
    'visited A (distance 0); B: ∞ → 4, C: ∞ → 1',
    'visited C (distance 1); B: 4 → 3, D: ∞ → 6',
    'visited B (distance 3); D: 6 → 4',
    'visited D (distance 4)',
    'finished: every distance is final',
  ]);
  assert.deepEqual(last(list).state.run.dist, { A: 0, B: 3, C: 1, D: 4 });
  assert.deepEqual(last(list).state.run.from, { A: null, B: 'C', C: 'A', D: 'B' });
});

test("dijkstra: says which nodes can't be reached", () => {
  const list = run([...edges('A-B:1', 'C-D:1'), { op: 'dijkstra', arg: 'A' }, ...steps(3)]);
  assert.equal(last(list).result, "finished: C, D can't be reached from A");
});

test('dijkstra refuses negative weights; prim and kruskal accept them', () => {
  const graph = edges('A-B:2', 'B-C:-3');
  assert.equal(last(run([...graph, { op: 'dijkstra', arg: 'A' }])).error, 'Dijkstra needs weights of 0 or more, but B-C is -3');
  assert.equal(last(run([...graph, { op: 'prim', arg: 'A' }, ...steps(2)])).result, 'added B-C (-3), reaching C');
  assert.equal(last(run([...graph, { op: 'kruskal' }, ...steps(1)])).result, 'added B-C (-3)');
});

test('dijkstra variant first_distance_is_final never lowers a distance', () => {
  const list = run([...PATHS, { op: 'dijkstra', arg: 'A' }, ...steps(4)], 'first_distance_is_final');
  assert.equal(list[7].result, 'visited C (distance 1); D: ∞ → 6', 'B stays at 4 even though A-C-B is 3');
  assert.deepEqual(last(list).state.run.dist, { A: 0, B: 4, C: 1, D: 6 });
});

test('dijkstra variant picks_cheapest_edge can finish a node too early', () => {
  // A chain of cheap edges reaches D at 4 before B (2 away) offers D at 3.
  const ops = [...edges('A-C:1', 'C-E:1', 'E-F:1', 'F-D:1', 'A-B:2', 'B-D:1'), { op: 'dijkstra', arg: 'A' }, ...steps(6)];
  assert.equal(last(run(ops)).state.run.dist.D, 3);
  const wrong = last(run(ops, 'picks_cheapest_edge')).state.run;
  assert.equal(wrong.dist.D, 4);
  assert.deepEqual(wrong.done, ['A', 'C', 'E', 'F', 'D', 'B']);
});

// ---------------------------------------------------------------- prim

test('prim: grows one tree from the start, always by the cheapest edge leaving it', () => {
  const list = run([...TREE, { op: 'prim', arg: 'A' }, ...steps(4)]);
  assert.deepEqual(results(list.slice(5)), [
    'the tree starts as just A',
    'added A-B (1), reaching B',
    'added A-C (3), reaching C',
    'added C-D (2), reaching D',
    'finished: the tree reaches all 4 nodes, total weight 6',
  ]);
});

test('prim variant prim_from_last_node builds a heavier tree or gets stuck', () => {
  const heavier = run([...TREE, { op: 'prim', arg: 'A' }, ...steps(4)], 'prim_from_last_node');
  assert.equal(heavier[7].result, 'added B-C (4), reaching C', 'A-C (3) is cheaper but starts at A, not B');
  assert.equal(last(heavier).result, 'finished: the tree reaches all 4 nodes, total weight 7');
  const stuck = last(run([...edges('A-B:1', 'A-C:2'), { op: 'prim', arg: 'A' }, ...steps(2)], 'prim_from_last_node'));
  assert.equal(stuck.error, 'stuck at B: every edge from B leads back into the tree');
});

// ------------------------------------------------------------- kruskal

test('kruskal: sorts the edges and keeps each one that joins two groups', () => {
  const list = run([...TREE, { op: 'kruskal' }, ...steps(4)]);
  assert.deepEqual(results(list.slice(5)), [
    'edges by weight: A-B (1), C-D (2), A-C (3), B-C (4), B-D (5)',
    'added A-B (1)',
    'added C-D (2)',
    'added A-C (3)',
    'finished: the tree connects all 4 nodes, total weight 6',
  ]);
});

const TRIANGLE = edges('A-B:1', 'B-C:2', 'A-C:3', 'C-D:4');

test('kruskal: skips an edge whose ends are already connected', () => {
  const list = run([...TRIANGLE, { op: 'kruskal' }, ...steps(5)]);
  assert.equal(list[7].result, 'skipped A-C (3): A and C are already connected, so it would make a cycle');
  assert.equal(list[8].result, 'added C-D (4)');
  assert.equal(last(list).result, 'finished: the tree connects all 4 nodes, total weight 7');
});

test('kruskal variant kruskal_no_cycle_check makes a cycle and leaves a node out', () => {
  const list = run([...TRIANGLE, { op: 'kruskal' }, ...steps(4)], 'kruskal_no_cycle_check');
  assert.equal(list[7].result, 'added A-C (3)');
  assert.equal(last(list).error, 'finished with total weight 6, but these groups never got connected: A B C | D');
});

// --------------------------------------------------------------- shared

test('weighted: bad edges, repeats and stepping before a start are reported', () => {
  assert.throws(() => run(edges('A-B')), TypeError, 'a weight is required');
  assert.throws(() => run(edges('A-B:1000')), TypeError, 'weights have at most 3 digits');
  assert.throws(() => run([{ op: 'prim', arg: 'A-B' }]), TypeError);
  assert.equal(last(run(edges('A-A:1'))).error, "a node can't connect to itself here");
  assert.equal(last(run(edges('A-B:1', 'B-A:2'))).error, 'B-A is already there');
  assert.equal(last(run([...edges('A-B:1'), { op: 'step' }])).error, 'start dijkstra, prim or kruskal first');
  assert.equal(last(run([...edges('A-B:1'), { op: 'prim', arg: 'Z' }])).error, "there's no node Z");
  assert.equal(last(run([{ op: 'kruskal' }])).error, 'add some edges first');
});

test('weighted: adding an edge stops the algorithm in progress', () => {
  const { state } = last(run([...edges('A-B:1'), { op: 'dijkstra', arg: 'A' }, ...edges('B-C:2')]));
  assert.equal(state.run, null);
});

test('weighted: view shows weights, distances and the best way into each node', () => {
  const view = weighted.view(run([...PATHS, { op: 'dijkstra', arg: 'A' }, ...steps(2)]).at(-1).state);
  const byId = Object.fromEntries(view.nodes.map((n) => [n.id, n]));
  assert.deepEqual(['A', 'B', 'C', 'D'].map((n) => byId[n].note), ['0', '3', '1', '6']);
  assert.deepEqual(['A', 'B', 'C', 'D'].map((n) => byId[n].mark), ['visited', 'frontier', 'current', 'frontier']);
  assert.deepEqual(view.edges.map((e) => [`${e.from}-${e.to}`, e.label, e.mark ?? null]), [
    ['A-B', 4, null], ['A-C', 1, 'path'], ['C-B', 2, 'path'], ['B-D', 1, null], ['C-D', 5, 'path'],
  ]);
  assert.deepEqual(view.panels[1].rows[1], ['B', '3', 'C', 'no']);
});

test('weighted: kruskal view marks tree edges and skipped edges', () => {
  const view = weighted.view(run([...TRIANGLE, { op: 'kruskal' }, ...steps(3)]).at(-1).state);
  assert.deepEqual(view.edges.map((e) => e.mark ?? null), ['path', 'path', 'done', null]);
  assert.deepEqual(view.panels.find((p) => p.title === 'Groups').items, ['A B C', 'D']);
  assert.equal(view.panels.find((p) => p.title === 'Edges by weight').items[3], 'C-D (4) ← next');
});

test('weighted: once the tree is complete, kruskal points at no next edge', () => {
  const view = weighted.view(run([...TREE, { op: 'kruskal' }, ...steps(3)]).at(-1).state);
  assert.deepEqual(view.panels.find((p) => p.title === 'Edges by weight').items, [
    'A-B (1) ✓ added', 'C-D (2) ✓ added', 'A-C (3) ✓ added', 'B-C (4)', 'B-D (5)',
  ]);
});

test('weighted: apply never changes the state it was given', () => {
  const freeze = (value) => {
    if (value && typeof value === 'object') { Object.values(value).forEach(freeze); Object.freeze(value); }
    return value;
  };
  for (const start of [{ op: 'dijkstra', arg: 'A' }, { op: 'prim', arg: 'A' }, { op: 'kruskal' }]) {
    for (const variant of [null, ...weighted.variants]) {
      const before = freeze(last(run([...TRIANGLE, start, ...steps(2)], variant)).state);
      const copy = JSON.stringify(before);
      weighted.apply(before, 'step', undefined, variant);
      assert.equal(JSON.stringify(before), copy);
    }
  }
});
