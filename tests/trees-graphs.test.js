// node --test: the binary search tree and graph widgets, including the
// common mistakes (variants) each one can replay.
import { test } from 'node:test';
import assert from 'node:assert/strict';

import { firstDivergence, runOps } from '../notes-to-study-page/lib/core.js';
import * as bst from '../notes-to-study-page/widgets/bst.js';
import * as graph from '../notes-to-study-page/widgets/graph.js';

const inserts = (...values) => values.map((v) => ({ op: 'insert', arg: v }));
const last = (steps) => steps.at(-1);
const visits = (steps) => steps.filter((s) => s.op === 'step').map((s) => s.result ?? s.error);

// ---------------------------------------------------------------- bst

test('bst: insert puts smaller values left and bigger values right', () => {
  const { state } = last(runOps(bst, inserts(8, 3, 10, 1, 6)));
  assert.equal(state.root.v, 8);
  assert.equal(state.root.l.v, 3);
  assert.equal(state.root.r.v, 10);
  assert.equal(state.root.l.l.v, 1);
  assert.equal(state.root.l.r.v, 6);
  assert.deepEqual(state.path, [8, 3, 6]);
});

test('bst: inserting a value twice is reported and changes nothing', () => {
  const steps = runOps(bst, inserts(8, 3, 3));
  assert.equal(last(steps).error, '3 is already in the tree');
  assert.deepEqual(last(steps).state.root, steps[1].state.root);
});

test('bst: search follows one path and says whether it found the value', () => {
  const base = inserts(8, 3, 10, 6);
  const hit = last(runOps(bst, [...base, { op: 'search', arg: 6 }]));
  assert.equal(hit.result, 'found 6');
  assert.deepEqual(hit.state.path, [8, 3, 6]);
  const miss = last(runOps(bst, [...base, { op: 'search', arg: 7 }]));
  assert.equal(miss.result, '7 not found');
  assert.deepEqual(miss.state.path, [8, 3, 6]);
  assert.equal(last(runOps(bst, [{ op: 'search', arg: 1 }])).result, '1 not found', 'empty tree');
});

test('bst: the four traversals visit in the textbook orders', () => {
  const tree = inserts(8, 3, 10, 1, 6, 14);
  const order = (kind) => visits(runOps(bst, [...tree, { op: kind }, ...Array(6).fill({ op: 'step' })]));
  assert.deepEqual(order('preorder'), ['visited 8', 'visited 3', 'visited 1', 'visited 6', 'visited 10', 'visited 14']);
  assert.deepEqual(order('inorder'), ['visited 1', 'visited 3', 'visited 6', 'visited 8', 'visited 10', 'visited 14']);
  assert.deepEqual(order('postorder'), ['visited 1', 'visited 6', 'visited 3', 'visited 14', 'visited 10', 'visited 8']);
  assert.deepEqual(order('levelorder'), ['visited 8', 'visited 3', 'visited 10', 'visited 1', 'visited 6', 'visited 14']);
});

test('bst: stepping past the end or without a traversal is reported', () => {
  assert.equal(last(runOps(bst, [{ op: 'step' }])).error, 'start a traversal first');
  const done = runOps(bst, [...inserts(5), { op: 'inorder' }, { op: 'step' }, { op: 'step' }]);
  assert.equal(last(done).result, 'traversal finished', 'finishing is news, not a mistake');
  assert.equal(last(done).error, undefined);
});

test('bst: a new insert cancels the traversal in progress', () => {
  const steps = runOps(bst, [...inserts(5, 2), { op: 'preorder' }, { op: 'step' }, { op: 'insert', arg: 9 }]);
  assert.equal(last(steps).state.trav, null);
});

test('bst variant insert_wrong_side mirrors the tree', () => {
  const ops = inserts(8, 3, 10);
  const wrong = last(runOps(bst, ops, 'insert_wrong_side')).state;
  assert.equal(wrong.root.r.v, 3);
  assert.equal(wrong.root.l.v, 10);
  assert.equal(firstDivergence(runOps(bst, ops), runOps(bst, ops, 'insert_wrong_side')), 1);
});

test('bst variant inorder_as_preorder visits the root first', () => {
  const ops = [...inserts(8, 3, 10), { op: 'inorder' }, { op: 'step' }];
  assert.equal(last(runOps(bst, ops)).result, 'visited 3');
  assert.equal(last(runOps(bst, ops, 'inorder_as_preorder')).result, 'visited 8');
});

test('bst: view lays nodes out left to right in sorted order, root on top', () => {
  const view = bst.view(last(runOps(bst, inserts(8, 3, 10))).state);
  assert.equal(view.layout, 'nodes');
  const byId = Object.fromEntries(view.nodes.map((n) => [n.id, n]));
  assert.ok(byId['3'].x < byId['8'].x && byId['8'].x < byId['10'].x);
  assert.ok(byId['8'].y < byId['3'].y);
  assert.deepEqual(view.edges, [{ from: '8', to: '3' }, { from: '8', to: '10' }]);
  assert.equal(byId['10'].mark, 'current', 'the last inserted node is highlighted');
  assert.equal(bst.view(bst.initial()).summary, 'empty tree');
});

test('bst: bad arguments are bugs, not student mistakes', () => {
  assert.throws(() => runOps(bst, [{ op: 'insert', arg: 'x' }]), TypeError);
  assert.throws(() => runOps(bst, [{ op: 'inorder', arg: 3 }]), TypeError);
  assert.throws(() => runOps(bst, [{ op: 'delete', arg: 3 }]), RangeError);
});

// -------------------------------------------------------------- graph

//   A - B - D
//   |   |
//   C - E
const EDGES = ['A-B', 'A-C', 'B-D', 'B-E', 'C-E'].map((e) => ({ op: 'add_edge', arg: e }));
const search = (kind, start, n, variant = null) =>
  visits(runOps(graph, [...EDGES, { op: kind, arg: start }, ...Array(n).fill({ op: 'step' })], variant));

test('graph: add_edge builds the adjacency list in the order edges were added', () => {
  const { state } = last(runOps(graph, EDGES));
  assert.deepEqual(state.nodes, ['A', 'B', 'C', 'D', 'E']);
  assert.deepEqual(state.adj, { A: ['B', 'C'], B: ['A', 'D', 'E'], C: ['A', 'E'], D: ['B'], E: ['B', 'C'] });
});

test('graph: duplicate edges and self loops are reported', () => {
  assert.equal(last(runOps(graph, [...EDGES, { op: 'add_edge', arg: 'B-A' }])).error, 'B-A is already there');
  assert.equal(last(runOps(graph, [{ op: 'add_edge', arg: 'A-A' }])).error, "a node can't connect to itself here");
});

test('graph: BFS visits level by level', () => {
  assert.deepEqual(search('bfs', 'A', 6), ['visited A', 'visited B', 'visited C', 'visited D', 'visited E', 'traversal finished: nothing left to visit']);
});

test('graph: DFS goes deep first, like the recursive version', () => {
  assert.deepEqual(search('dfs', 'A', 6), ['visited A', 'visited B', 'visited D', 'visited E', 'visited C', 'traversal finished: nothing left to visit']);
});

test('graph: BFS shows its queue and DFS its stack', () => {
  const bfs = graph.view(last(runOps(graph, [...EDGES, { op: 'bfs', arg: 'A' }, { op: 'step' }])).state);
  assert.deepEqual(bfs.panels[1], { title: 'Queue (front first)', kind: 'chips', items: ['B', 'C'] });
  const dfs = graph.view(last(runOps(graph, [...EDGES, { op: 'dfs', arg: 'A' }, { op: 'step' }])).state);
  assert.deepEqual(dfs.panels[1], { title: 'Stack (top first)', kind: 'chips', items: ['B', 'C'] });
});

test('graph: starting from a missing node or stepping without a search is reported', () => {
  assert.equal(last(runOps(graph, [...EDGES, { op: 'bfs', arg: 'Z' }])).error, "there's no node Z");
  assert.equal(last(runOps(graph, [{ op: 'step' }])).error, 'start bfs or dfs first');
});

test('graph variant bfs_uses_stack goes deep instead of wide', () => {
  const correct = search('bfs', 'A', 3);
  const wrong = search('bfs', 'A', 3, 'bfs_uses_stack');
  assert.deepEqual(correct, ['visited A', 'visited B', 'visited C']);
  assert.deepEqual(wrong, ['visited A', 'visited C', 'visited E']);
});

test('graph variant no_visited_check visits nodes again', () => {
  const wrong = search('bfs', 'A', 5, 'no_visited_check');
  assert.equal(new Set(wrong).size < wrong.length, true, 'some node is visited twice');
});

test('graph: view draws each edge once and shows the adjacency matrix', () => {
  const view = graph.view(last(runOps(graph, EDGES)).state);
  assert.equal(view.edges.length, 5);
  const matrix = view.panels.find((p) => p.kind === 'table');
  assert.deepEqual(matrix.header, ['', 'A', 'B', 'C', 'D', 'E']);
  assert.deepEqual(matrix.rows[0], ['A', '0', '1', '1', '0', '0']);
  for (const node of view.nodes) {
    assert.ok(node.x >= 0 && node.x <= 1 && node.y >= 0 && node.y <= 1, `${node.id} inside the picture`);
  }
});

test('graph: bad arguments are bugs, not student mistakes', () => {
  assert.throws(() => runOps(graph, [{ op: 'add_edge', arg: 'AB' }]), TypeError);
  assert.throws(() => runOps(graph, [{ op: 'bfs', arg: 3 }]), TypeError);
});
