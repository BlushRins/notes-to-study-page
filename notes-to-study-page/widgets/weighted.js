// Weighted undirected graph: build it edge by edge (A-B:4 joins A and B with
// weight 4), then run Dijkstra's shortest paths or a minimum spanning tree
// (Prim's or Kruskal's), one node or edge per "step". Ties go to whichever
// node or edge was added first.
// Ops and variants must match widgets/weighted.json.

export const id = 'weighted';
export const ops = ['add_edge', 'dijkstra', 'prim', 'kruskal', 'step'];
export const variants = ['first_distance_is_final', 'picks_cheapest_edge', 'prim_from_last_node', 'kruskal_no_cycle_check'];

const LABEL = /^[A-Za-z0-9]{1,8}$/;
const WEIGHTED_EDGE = /^([A-Za-z0-9]{1,8})-([A-Za-z0-9]{1,8}):(-?[0-9]{1,3})$/;

const ok = (state, result) => ({ state, result, error: undefined });
const fail = (state, error) => ({ state, result: undefined, error });
const named = (edge) => `${edge.a}-${edge.b} (${edge.w})`;
const shown = (distance) => (distance === null ? '∞' : String(distance));
const totalWeight = (state, tree) => tree.reduce((sum, index) => sum + state.edges[index].w, 0);
const touches = (edge, node) => edge.a === node || edge.b === node;
const otherEnd = (edge, node) => (edge.a === node ? edge.b : edge.a);

/**
 * `nodes` keeps first-seen order; `edges` keeps the order they were added,
 * each as {a, b, w}. `run` is the algorithm in progress, or null.
 */
export function initial() {
  return { nodes: [], edges: [], run: null };
}

export function apply(state, op, arg, variant = null) {
  switch (op) {
    case 'add_edge': {
      const match = typeof arg === 'string' ? WEIGHTED_EDGE.exec(arg) : null;
      if (!match) throw new TypeError('add_edge needs a weighted edge like A-B:4');
      const [, a, b, w] = match;
      if (a === b) return fail(state, "a node can't connect to itself here");
      if (state.edges.some((e) => touches(e, a) && touches(e, b))) return fail(state, `${a}-${b} is already there`);
      const nodes = [...state.nodes];
      for (const node of [a, b]) if (!nodes.includes(node)) nodes.push(node);
      return ok({ nodes, edges: [...state.edges, { a, b, w: Number(w) }], run: null }, undefined);
    }
    case 'dijkstra':
    case 'prim': {
      if (typeof arg !== 'string' || !LABEL.test(arg)) throw new TypeError(`${op} needs a start node like A`);
      if (!state.nodes.includes(arg)) return fail(state, `there's no node ${arg}`);
      if (op === 'prim') return ok({ ...state, run: { kind: 'prim', start: arg, inTree: [arg], tree: [] } }, `the tree starts as just ${arg}`);
      const negative = state.edges.find((e) => e.w < 0);
      if (negative) return fail(state, `Dijkstra needs weights of 0 or more, but ${negative.a}-${negative.b} is ${negative.w}`);
      const blank = (value) => Object.fromEntries(state.nodes.map((n) => [n, n === arg ? value : null]));
      // `from` is the node a distance came through; `via` is the weight of
      // that last edge (only the picks_cheapest_edge mistake looks at it).
      const run = { kind: 'dijkstra', start: arg, dist: blank(0), from: blank(null), via: blank(0), done: [] };
      return ok({ ...state, run }, `${arg} starts at 0; every other node starts at ∞`);
    }
    case 'kruskal': {
      if (state.edges.length === 0) return fail(state, 'add some edges first');
      const order = state.edges.map((_, i) => i).sort((i, j) => state.edges[i].w - state.edges[j].w || i - j);
      const group = Object.fromEntries(state.nodes.map((n) => [n, n]));
      const run = { kind: 'kruskal', order, next: 0, tree: [], skipped: [], group };
      return ok({ ...state, run }, `edges by weight: ${order.map((i) => named(state.edges[i])).join(', ')}`);
    }
    case 'step':
      if (state.run === null) return fail(state, 'start dijkstra, prim or kruskal first');
      if (state.run.kind === 'dijkstra') return stepDijkstra(state, variant);
      return state.run.kind === 'prim' ? stepPrim(state, variant) : stepKruskal(state, variant);
    default:
      throw new RangeError(`weighted has no op ${op}`);
  }
}

// Dijkstra: visit the unvisited node with the smallest distance so far (its
// distance is now final), then check its edges: a shorter way to a neighbor
// replaces the old distance.
function stepDijkstra(state, variant) {
  const run = state.run;
  const rank = variant === 'picks_cheapest_edge' ? run.via : run.dist;
  let node = null;
  for (const n of state.nodes) {
    if (run.dist[n] === null || run.done.includes(n)) continue;
    if (node === null || rank[n] < rank[node]) node = n;
  }
  if (node === null) {
    const unreached = state.nodes.filter((n) => run.dist[n] === null);
    return ok(state, unreached.length > 0
      ? `finished: ${unreached.join(', ')} can't be reached from ${run.start}`
      : 'finished: every distance is final');
  }
  const dist = { ...run.dist };
  const from = { ...run.from };
  const via = { ...run.via };
  const changes = [];
  for (const edge of state.edges) {
    if (!touches(edge, node)) continue;
    const next = otherEnd(edge, node);
    if (run.done.includes(next)) continue;
    const old = dist[next];
    const total = dist[node] + edge.w;
    if (old !== null && (variant === 'first_distance_is_final' || total >= old)) continue;
    dist[next] = total;
    from[next] = node;
    via[next] = edge.w;
    changes.push(`${next}: ${shown(old)} → ${total}`);
  }
  const result = `visited ${node} (distance ${dist[node]})${changes.length > 0 ? `; ${changes.join(', ')}` : ''}`;
  return ok({ ...state, run: { ...run, dist, from, via, done: [...run.done, node] } }, result);
}

// Prim: add the cheapest edge with one end in the tree and one end outside.
function stepPrim(state, variant) {
  const run = state.run;
  const last = run.inTree.at(-1);
  let best = null;
  state.edges.forEach((edge, index) => {
    if (run.inTree.includes(edge.a) === run.inTree.includes(edge.b)) return; // not leaving the tree
    if (variant === 'prim_from_last_node' && !touches(edge, last)) return;
    if (best === null || edge.w < state.edges[best].w) best = index;
  });
  if (best === null) {
    const outside = state.nodes.filter((n) => !run.inTree.includes(n));
    if (outside.length === 0) return ok(state, `finished: the tree reaches all ${state.nodes.length} nodes, total weight ${totalWeight(state, run.tree)}`);
    if (variant === 'prim_from_last_node') return fail(state, `stuck at ${last}: every edge from ${last} leads back into the tree`);
    return ok(state, `finished: ${outside.join(', ')} can't be reached`);
  }
  const edge = state.edges[best];
  const added = run.inTree.includes(edge.a) ? edge.b : edge.a;
  return ok({ ...state, run: { ...run, inTree: [...run.inTree, added], tree: [...run.tree, best] } }, `added ${named(edge)}, reaching ${added}`);
}

// Kruskal: go through the edges from lightest to heaviest and keep each one
// that joins two separate groups. An edge inside one group would make a cycle.
function stepKruskal(state, variant) {
  const run = state.run;
  if (run.tree.length === state.nodes.length - 1 || run.next === run.order.length) {
    const groups = groupsOf(state, run.group);
    const total = totalWeight(state, run.tree);
    if (groups.length === 1) return ok(state, `finished: the tree connects all ${state.nodes.length} nodes, total weight ${total}`);
    return fail(state, `finished with total weight ${total}, but these groups never got connected: ${groups.join(' | ')}`);
  }
  const index = run.order[run.next];
  const edge = state.edges[index];
  const [keep, merge] = [run.group[edge.a], run.group[edge.b]];
  if (keep === merge && variant !== 'kruskal_no_cycle_check') {
    const result = `skipped ${named(edge)}: ${edge.a} and ${edge.b} are already connected, so it would make a cycle`;
    return ok({ ...state, run: { ...run, next: run.next + 1, skipped: [...run.skipped, index] } }, result);
  }
  const group = Object.fromEntries(Object.entries(run.group).map(([n, g]) => [n, g === merge ? keep : g]));
  return ok({ ...state, run: { ...run, next: run.next + 1, tree: [...run.tree, index], group } }, `added ${named(edge)}`);
}

// Kruskal's groups as text, like "A B C", in first-seen order.
function groupsOf(state, group) {
  const members = {};
  for (const n of state.nodes) (members[group[n]] ??= []).push(n);
  return Object.values(members).map((list) => list.join(' '));
}

/**
 * Nodes on a circle in first-seen order with every edge's weight, plus what
 * the running algorithm keeps track of: Dijkstra's distances, the spanning
 * tree so far, or Kruskal's sorted edges and groups.
 */
export function view(state) {
  const n = state.nodes.length;
  const run = state.run;
  const marks = {};
  const notes = {};
  const edgeMarks = {};
  const panels = [];
  let legend = [];
  let summary = n === 0 ? 'empty graph' : `weighted graph with ${n} nodes and ${state.edges.length} edges`;
  const edgeIndex = (a, b) => state.edges.findIndex((e) => touches(e, a) && touches(e, b));

  if (run?.kind === 'dijkstra') {
    for (const node of state.nodes) {
      notes[node] = shown(run.dist[node]);
      if (run.done.includes(node)) marks[node] = 'visited';
      else if (run.dist[node] !== null) marks[node] = 'frontier';
      if (run.from[node] !== null) edgeMarks[edgeIndex(node, run.from[node])] = 'path';
    }
    if (run.done.length > 0) marks[run.done.at(-1)] = 'current';
    panels.push({ title: 'Visit order', kind: 'chips', items: [...run.done] });
    panels.push({
      title: 'Distances',
      kind: 'table',
      header: ['', 'distance', 'from', 'final'],
      rows: state.nodes.map((node) => [node, shown(run.dist[node]), run.from[node] ?? '–', run.done.includes(node) ? 'yes' : 'no']),
    });
    legend = [['current', 'just visited'], ['visited', 'distance is final'], ['frontier', 'has a distance that may still drop'], ['edge-path', 'best way in so far']];
    summary = `Dijkstra from ${run.start}: ${run.done.length} of ${n} distances final`;
  } else if (run?.kind === 'prim') {
    for (const node of run.inTree) marks[node] = 'visited';
    for (const edge of state.edges) {
      const aIn = run.inTree.includes(edge.a);
      if (aIn !== run.inTree.includes(edge.b)) marks[aIn ? edge.b : edge.a] = 'frontier';
    }
    marks[run.inTree.at(-1)] = 'current';
    for (const index of run.tree) edgeMarks[index] = 'path';
    panels.push({ title: 'Tree edges', kind: 'chips', items: run.tree.map((i) => named(state.edges[i])) });
    panels.push({ title: 'In the tree', kind: 'chips', items: [...run.inTree] });
    legend = [['current', 'just added'], ['visited', 'in the tree'], ['frontier', 'one edge from the tree'], ['edge-path', 'tree edge']];
    summary = `Prim from ${run.start}: ${run.tree.length} tree edges, total weight ${totalWeight(state, run.tree)}`;
  } else if (run?.kind === 'kruskal') {
    for (const index of run.tree) {
      edgeMarks[index] = 'path';
      marks[state.edges[index].a] = 'visited';
      marks[state.edges[index].b] = 'visited';
    }
    for (const index of run.skipped) edgeMarks[index] = 'done';
    if (run.next > 0) {
      const checked = state.edges[run.order[run.next - 1]];
      marks[checked.a] = 'current';
      marks[checked.b] = 'current';
    }
    panels.push({ title: 'Tree edges', kind: 'chips', items: run.tree.map((i) => named(state.edges[i])) });
    panels.push({ title: 'Groups', kind: 'chips', items: groupsOf(state, run.group) });
    const complete = run.tree.length === state.nodes.length - 1;
    panels.push({
      title: 'Edges by weight',
      kind: 'lines',
      items: run.order.map((index, k) => {
        const status = run.tree.includes(index) ? ' ✓ added' : run.skipped.includes(index) ? ' ✗ makes a cycle' : k === run.next && !complete ? ' ← next' : '';
        return named(state.edges[index]) + status;
      }),
    });
    legend = [['current', 'edge just checked'], ['visited', 'touched by a tree edge'], ['edge-path', 'tree edge'], ['edge-done', 'skipped: makes a cycle']];
    summary = `Kruskal: ${run.tree.length} tree edges, total weight ${totalWeight(state, run.tree)}`;
  }

  if (n > 0) {
    panels.push({
      title: 'Adjacency list',
      kind: 'lines',
      items: state.nodes.map((node) => `${node}: ${state.edges.filter((e) => touches(e, node)).map((e) => `${otherEnd(e, node)} (${e.w})`).join(', ')}`),
    });
  }
  return {
    layout: 'nodes',
    nodes: state.nodes.map((node, i) => {
      const angle = -Math.PI / 2 + (2 * Math.PI * i) / Math.max(n, 1);
      return {
        id: node,
        label: node,
        x: n === 1 ? 0.5 : 0.5 + 0.38 * Math.cos(angle),
        y: n === 1 ? 0.5 : 0.5 + 0.38 * Math.sin(angle),
        mark: marks[node] ?? null,
        ...(node in notes ? { note: notes[node] } : {}),
      };
    }),
    edges: state.edges.map((edge, index) => ({ from: edge.a, to: edge.b, label: edge.w, ...(edgeMarks[index] ? { mark: edgeMarks[index] } : {}) })),
    panels,
    legend,
    summary,
  };
}
