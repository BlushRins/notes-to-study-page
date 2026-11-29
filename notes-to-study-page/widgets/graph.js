// Undirected graph widget: build it edge by edge, then run BFS or DFS one
// visit per "step". Neighbors are explored in the order their edges were
// added, which is the order the adjacency list shows.
// Ops and variants must match widgets/graph.json.

export const id = 'graph';
export const ops = ['add_edge', 'bfs', 'dfs', 'step'];
export const variants = ['bfs_uses_stack', 'no_visited_check'];

const LABEL = /^[A-Za-z0-9]{1,8}$/;
const EDGE = /^([A-Za-z0-9]{1,8})-([A-Za-z0-9]{1,8})$/;

/**
 * `nodes` keeps first-seen order; `adj` maps each node to its neighbors.
 * `trav` is the search in progress: the frontier (BFS queue or DFS stack,
 * front/top first is decided by the kind), the nodes already discovered,
 * and the visit order so far.
 */
export function initial() {
  return { nodes: [], adj: {}, trav: null };
}

export function apply(state, op, arg, variant = null) {
  switch (op) {
    case 'add_edge': {
      const match = typeof arg === 'string' ? EDGE.exec(arg) : null;
      if (!match) throw new TypeError('add_edge needs an edge like A-B');
      const [, a, b] = match;
      if (a === b) return { state, result: undefined, error: "a node can't connect to itself here" };
      if ((state.adj[a] ?? []).includes(b)) return { state, result: undefined, error: `${a}-${b} is already there` };
      const nodes = [...state.nodes];
      for (const node of [a, b]) if (!nodes.includes(node)) nodes.push(node);
      const adj = { ...state.adj, [a]: [...(state.adj[a] ?? []), b], [b]: [...(state.adj[b] ?? []), a] };
      return { state: { nodes, adj, trav: null }, result: undefined, error: undefined };
    }
    case 'bfs':
    case 'dfs': {
      if (typeof arg !== 'string' || !LABEL.test(arg)) throw new TypeError(`${op} needs a start node like A`);
      if (!state.nodes.includes(arg)) return { state, result: undefined, error: `there's no node ${arg}` };
      return {
        state: { ...state, trav: { kind: op, frontier: [arg], seen: [arg], visited: [] } },
        result: undefined,
        error: undefined,
      };
    }
    case 'step':
      if (state.trav === null) return { state, result: undefined, error: 'start bfs or dfs first' };
      return state.trav.kind === 'bfs' ? stepBfs(state, variant) : stepDfs(state, variant);
    default:
      throw new RangeError(`graph has no op ${op}`);
  }
}

// BFS: take the oldest node in the queue, visit it, queue its undiscovered
// neighbors. A node counts as discovered as soon as it is queued.
function stepBfs(state, variant) {
  const trav = state.trav;
  if (trav.frontier.length === 0) return finished(state);
  const takeFromBack = variant === 'bfs_uses_stack';
  const node = takeFromBack ? trav.frontier.at(-1) : trav.frontier[0];
  const frontier = takeFromBack ? trav.frontier.slice(0, -1) : trav.frontier.slice(1);
  const seen = [...trav.seen];
  for (const next of state.adj[node]) {
    if (variant === 'no_visited_check' || !seen.includes(next)) {
      if (!seen.includes(next)) seen.push(next);
      frontier.push(next);
    }
  }
  return visit(state, { ...trav, frontier, seen }, node);
}

// DFS: take the newest node on the stack, skip it if already visited,
// otherwise visit it and push its unvisited neighbors so the first neighbor
// ends up on top (the same order as recursive DFS).
function stepDfs(state, variant) {
  const trav = state.trav;
  const frontier = [...trav.frontier];
  let node;
  do {
    if (frontier.length === 0) return finished(state);
    node = frontier.pop();
  } while (variant !== 'no_visited_check' && trav.visited.includes(node));
  const seen = [...trav.seen];
  const next = state.adj[node].filter((n) => variant === 'no_visited_check' || !trav.visited.includes(n));
  for (const n of [...next].reverse()) {
    frontier.push(n);
    if (!seen.includes(n)) seen.push(n);
  }
  return visit(state, { ...trav, frontier, seen }, node);
}

function visit(state, trav, node) {
  return {
    state: { ...state, trav: { ...trav, visited: [...trav.visited, node] } },
    result: `visited ${node}`,
    error: undefined,
  };
}

function finished(state) {
  return { state, result: 'traversal finished: nothing left to visit', error: undefined };
}

/**
 * Nodes on a circle in first-seen order, plus the adjacency list and matrix
 * as panels, and during a search the visit order and the queue or stack.
 */
export function view(state) {
  const n = state.nodes.length;
  const marks = {};
  const panels = [];
  const trav = state.trav;
  if (trav !== null) {
    for (const node of trav.frontier) marks[node] = 'frontier';
    for (const node of trav.visited) marks[node] = 'visited';
    if (trav.visited.length > 0) marks[trav.visited.at(-1)] = 'current';
    panels.push({ title: 'Visit order', kind: 'chips', items: [...trav.visited] });
    panels.push(
      trav.kind === 'bfs'
        ? { title: 'Queue (front first)', kind: 'chips', items: [...trav.frontier] }
        : { title: 'Stack (top first)', kind: 'chips', items: [...trav.frontier].reverse() },
    );
  }
  if (n > 0) {
    panels.push({
      title: 'Adjacency list',
      kind: 'lines',
      items: state.nodes.map((node) => `${node}: ${state.adj[node].join(', ')}`),
    });
    panels.push({
      title: 'Adjacency matrix',
      kind: 'table',
      header: ['', ...state.nodes],
      rows: state.nodes.map((a) => [a, ...state.nodes.map((b) => (state.adj[a].includes(b) ? '1' : '0'))]),
    });
  }
  const edges = [];
  for (const a of state.nodes) {
    for (const b of state.adj[a]) {
      if (state.nodes.indexOf(a) < state.nodes.indexOf(b)) edges.push({ from: a, to: b });
    }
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
      };
    }),
    edges,
    panels,
    summary: n === 0 ? 'empty graph' : `graph with ${n} nodes and ${edges.length} edges`,
  };
}
