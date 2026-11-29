// Directed graph for topological sort. A-B is an arrow from A to B: A has to
// come before B. Run Kahn's algorithm (keep taking a node nothing points to)
// or the DFS method (a node goes at the front of the order when it finishes),
// one step at a time. Ties go to whichever node or edge was added first.
// Ops and variants must match widgets/topo.json.

export const id = 'topo';
export const ops = ['add_node', 'add_edge', 'kahn', 'dfs', 'step'];
export const variants = ['enqueue_too_early', 'dfs_discovery_order'];

const LABEL = /^[A-Za-z0-9]{1,8}$/;
const EDGE = /^([A-Za-z0-9]{1,8})-([A-Za-z0-9]{1,8})$/;

const ok = (state, result) => ({ state, result, error: undefined });
const fail = (state, error) => ({ state, result: undefined, error });

/**
 * `nodes` keeps first-seen order; `out` maps each node to the nodes it points
 * to, in the order the edges were added. `run` is Kahn or DFS in progress.
 */
export function initial() {
  return { nodes: [], out: {}, run: null };
}

export function apply(state, op, arg, variant = null) {
  switch (op) {
    case 'add_node': {
      if (typeof arg !== 'string' || !LABEL.test(arg)) throw new TypeError('add_node needs a node name like A');
      if (state.nodes.includes(arg)) return fail(state, `${arg} is already there`);
      return ok({ nodes: [...state.nodes, arg], out: { ...state.out, [arg]: [] }, run: null }, undefined);
    }
    case 'add_edge': {
      const match = typeof arg === 'string' ? EDGE.exec(arg) : null;
      if (!match) throw new TypeError('add_edge needs an edge like A-B');
      const [, a, b] = match;
      if (a === b) return fail(state, "a node can't point to itself (that's already a cycle)");
      if ((state.out[a] ?? []).includes(b)) return fail(state, `${a}-${b} is already there`);
      const nodes = [...state.nodes];
      const out = { ...state.out };
      for (const node of [a, b]) {
        if (!nodes.includes(node)) {
          nodes.push(node);
          out[node] = [];
        }
      }
      out[a] = [...out[a], b];
      return ok({ nodes, out, run: null }, undefined);
    }
    case 'kahn': {
      if (state.nodes.length === 0) return fail(state, 'add some nodes first');
      const indeg = Object.fromEntries(state.nodes.map((n) => [n, 0]));
      for (const a of state.nodes) for (const b of state.out[a]) indeg[b] += 1;
      const queue = state.nodes.filter((n) => indeg[n] === 0);
      if (queue.length === 0) return fail(state, 'every node has an arrow coming in, so the graph has a cycle');
      return ok({ ...state, run: { kind: 'kahn', indeg, queue, order: [] } }, `nothing points to ${queue.join(', ')}, so the queue starts with ${queue.length === 1 ? 'it' : 'them'}`);
    }
    case 'dfs': {
      if (state.nodes.length === 0) return fail(state, 'add some nodes first');
      return ok({ ...state, run: { kind: 'dfs', stack: [], status: {}, parent: {}, order: [] } }, 'each node goes at the front of the order when it finishes');
    }
    case 'step':
      if (state.run === null) return fail(state, 'start kahn or dfs first');
      return state.run.kind === 'kahn' ? stepKahn(state, variant) : stepDfs(state, variant);
    default:
      throw new RangeError(`topo has no op ${op}`);
  }
}

// Kahn: take the node at the front of the queue, put it next in the order
// and remove its arrows. A node joins the queue once nothing points to it.
function stepKahn(state, variant) {
  const run = state.run;
  if (run.queue.length === 0) {
    const left = state.nodes.filter((n) => !run.order.includes(n));
    if (left.length === 0) return fail(state, finishedText(state, run.order));
    return fail(state, `stuck: ${left.join(', ')} still have arrows coming in, so the graph has a cycle`);
  }
  const [node, ...queue] = run.queue;
  const order = [...run.order, node];
  const indeg = { ...run.indeg };
  const queued = [];
  for (const next of state.out[node]) {
    indeg[next] -= 1;
    // The mistake variant queues a node as soon as one arrow into it is gone.
    const ready = variant === 'enqueue_too_early' ? !queue.includes(next) && !order.includes(next) : indeg[next] === 0;
    if (ready) {
      queue.push(next);
      queued.push(next);
    }
  }
  const result = `took ${node}${queued.length > 0 ? `; queued ${queued.join(', ')}` : ''}`;
  return ok({ ...state, run: { ...run, indeg, queue, order } }, result);
}

// DFS: from the node on top of the stack, follow its first arrow to a node
// not started yet. With none left, the node finishes and goes at the front
// of the order. With an empty stack, start again from the first node not
// started. An arrow back to a started, unfinished node means a cycle.
function stepDfs(state, variant) {
  const run = state.run;
  const top = run.stack.at(-1);
  if (top === undefined) {
    const root = state.nodes.find((n) => !(n in run.status));
    if (root === undefined) return fail(state, finishedText(state, run.order));
    return enter(state, root, null, variant);
  }
  const next = state.out[top].find((n) => run.status[n] !== 'done');
  if (next === undefined) {
    const order = variant === 'dfs_discovery_order' ? run.order : [top, ...run.order];
    const result = variant === 'dfs_discovery_order' ? `finished ${top}` : `finished ${top}, so it goes at the front: ${order.join(', ')}`;
    return ok({ ...state, run: { ...run, stack: run.stack.slice(0, -1), status: { ...run.status, [top]: 'done' }, order } }, result);
  }
  if (run.status[next] === 'open') return fail(state, `found a cycle: ${top} points back to ${next}, which hasn't finished yet`);
  return enter(state, next, top, variant);
}

function enter(state, node, parent, variant) {
  const run = state.run;
  const wrong = variant === 'dfs_discovery_order';
  const order = wrong ? [...run.order, node] : run.order;
  const moved = parent === null ? `start at ${node}` : `go from ${parent} to ${node}`;
  return ok({
    ...state,
    run: { ...run, stack: [...run.stack, node], status: { ...run.status, [node]: 'open' }, parent: { ...run.parent, [node]: parent }, order },
  }, wrong ? `${moved} and write it down` : moved);
}

// The finished order, plus any arrow that points backwards in it (which a
// correct topological order never has).
function finishedText(state, order) {
  const backwards = [];
  for (const a of state.nodes) {
    for (const b of state.out[a]) if (order.indexOf(a) > order.indexOf(b)) backwards.push(`${a}→${b}`);
  }
  if (backwards.length === 0) return `finished: ${order.join(', ')}`;
  return `finished: ${order.join(', ')}, but ${backwards.join(', ')} ${backwards.length === 1 ? 'points' : 'point'} backwards`;
}

/**
 * Nodes in columns, left to right: a node sits one column right of the
 * furthest node that points to it. Plus what the running method keeps:
 * Kahn's queue and in-degrees, or the DFS stack, and the order so far.
 */
export function view(state) {
  const n = state.nodes.length;
  const run = state.run;
  const marks = {};
  const notes = {};
  const edgeMarks = {};
  const panels = [];
  let legend = [];
  let edgeCount = 0;
  for (const a of state.nodes) edgeCount += state.out[a].length;
  let summary = n === 0 ? 'empty graph' : `directed graph with ${n} nodes and ${edgeCount} edges`;

  if (run?.kind === 'kahn') {
    for (const node of state.nodes) if (!run.order.includes(node)) notes[node] = `in ${run.indeg[node]}`;
    for (const node of run.queue) marks[node] = 'frontier';
    for (const node of run.order) marks[node] = 'visited';
    if (run.order.length > 0) marks[run.order.at(-1)] = 'current';
    for (const a of run.order) for (const b of state.out[a]) edgeMarks[`${a}>${b}`] = 'done';
    panels.push({ title: 'Queue (front first)', kind: 'chips', items: [...run.queue] });
    panels.push({ title: 'Order so far', kind: 'chips', items: [...run.order] });
    legend = [['current', 'just taken'], ['visited', 'in the order'], ['frontier', 'in the queue'], ['edge-done', 'removed']];
    summary = `Kahn: ${run.order.length} of ${n} nodes in the order`;
  } else if (run?.kind === 'dfs') {
    for (const [node, status] of Object.entries(run.status)) marks[node] = status === 'done' ? 'visited' : 'frontier';
    if (run.stack.length > 0) marks[run.stack.at(-1)] = 'current';
    for (const [node, parent] of Object.entries(run.parent)) if (parent !== null) edgeMarks[`${parent}>${node}`] = 'path';
    panels.push({ title: 'Stack (top first)', kind: 'chips', items: [...run.stack].reverse() });
    panels.push({ title: 'Order so far', kind: 'chips', items: [...run.order] });
    legend = [['current', 'now'], ['frontier', 'started, not finished'], ['visited', 'finished'], ['edge-path', 'DFS went this way']];
    const finished = Object.values(run.status).filter((s) => s === 'done').length;
    summary = `DFS: ${finished} of ${n} nodes finished`;
  }
  if (n > 0) {
    panels.push({ title: 'Points to', kind: 'lines', items: state.nodes.map((a) => `${a} → ${state.out[a].join(', ') || 'nothing'}`) });
  }

  // Columns: the longest chain of arrows into each node (capped, so a cycle
  // can't push nodes right forever).
  const level = Object.fromEntries(state.nodes.map((node) => [node, 0]));
  for (let round = 0; round < n; round += 1) {
    for (const a of state.nodes) for (const b of state.out[a]) level[b] = Math.min(n - 1, Math.max(level[b], level[a] + 1));
  }
  const columns = [...new Set(state.nodes.map((node) => level[node]))].sort((x, y) => x - y);
  const spread = (index, count, low, high) => (count === 1 ? 0.5 : low + ((high - low) * index) / (count - 1));
  const position = {};
  columns.forEach((value, c) => {
    const members = state.nodes.filter((node) => level[node] === value);
    members.forEach((node, r) => { position[node] = [spread(c, columns.length, 0.06, 0.94), spread(r, members.length, 0.1, 0.9)]; });
  });

  const edges = [];
  for (const a of state.nodes) {
    for (const b of state.out[a]) edges.push({ from: a, to: b, ...(edgeMarks[`${a}>${b}`] ? { mark: edgeMarks[`${a}>${b}`] } : {}) });
  }
  return {
    layout: 'nodes',
    directed: true,
    nodes: state.nodes.map((node) => ({
      id: node,
      label: node,
      x: position[node][0],
      y: position[node][1],
      mark: marks[node] ?? null,
      ...(node in notes ? { note: notes[node] } : {}),
    })),
    edges,
    panels,
    legend,
    summary,
  };
}
