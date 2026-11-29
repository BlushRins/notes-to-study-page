// Binary search tree widget: insert, search, and the four traversals,
// one visit per "step". Ops and variants must match widgets/bst.json.

export const id = 'bst';
export const ops = ['insert', 'search', 'preorder', 'inorder', 'postorder', 'levelorder', 'step'];
export const variants = ['insert_wrong_side', 'inorder_as_preorder'];

const TRAVERSALS = ['preorder', 'inorder', 'postorder', 'levelorder'];

/**
 * State is plain JSON: `root` is a nested { v, l, r } tree, `path` the nodes
 * the last insert or search walked through, and `trav` the traversal in
 * progress: its full visit order and how many visits have been shown.
 */
export function initial() {
  return { root: null, path: [], found: null, trav: null };
}

export function apply(state, op, arg, variant = null) {
  switch (op) {
    case 'insert': {
      requireInt(op, arg);
      const path = [];
      let duplicate = false;
      const goLeft = (v, at) => (variant === 'insert_wrong_side' ? v > at : v < at);
      const insert = (node) => {
        if (node === null) {
          path.push(arg);
          return { v: arg, l: null, r: null };
        }
        path.push(node.v);
        if (arg === node.v) {
          duplicate = true;
          return node;
        }
        return goLeft(arg, node.v) ? { ...node, l: insert(node.l) } : { ...node, r: insert(node.r) };
      };
      const root = insert(state.root);
      if (duplicate) return { state: { ...state, path, found: arg, trav: null }, result: undefined, error: `${arg} is already in the tree` };
      return { state: { root, path, found: null, trav: null }, result: undefined, error: undefined };
    }
    case 'search': {
      requireInt(op, arg);
      const path = [];
      let node = state.root;
      while (node !== null) {
        path.push(node.v);
        if (arg === node.v) break;
        node = arg < node.v ? node.l : node.r;
      }
      const found = node !== null;
      return {
        state: { ...state, path, found: found ? arg : null, trav: null },
        result: found ? `found ${arg}` : `${arg} not found`,
        error: undefined,
      };
    }
    case 'step': {
      const trav = state.trav;
      if (trav === null) return { state, result: undefined, error: 'start a traversal first' };
      if (trav.shown >= trav.order.length) return { state, result: undefined, error: 'traversal finished' };
      const visited = trav.order[trav.shown];
      return { state: { ...state, trav: { ...trav, shown: trav.shown + 1 } }, result: `visited ${visited}`, error: undefined };
    }
    default:
      if (!TRAVERSALS.includes(op)) throw new RangeError(`bst has no op ${op}`);
      if (arg !== undefined) throw new TypeError(`${op} takes no argument`);
      return {
        state: { ...state, path: [], found: null, trav: { kind: op, order: traversal(state.root, op, variant), shown: 0 } },
        result: undefined,
        error: undefined,
      };
  }
}

/** Every value in visiting order for one traversal. */
export function traversal(root, kind, variant = null) {
  const order = [];
  const walk = (node, how) => {
    if (node === null) return;
    if (how === 'preorder') order.push(node.v);
    walk(node.l, how);
    if (how === 'inorder') order.push(node.v);
    walk(node.r, how);
    if (how === 'postorder') order.push(node.v);
  };
  if (kind === 'levelorder') {
    const queue = root === null ? [] : [root];
    while (queue.length > 0) {
      const node = queue.shift();
      order.push(node.v);
      if (node.l !== null) queue.push(node.l);
      if (node.r !== null) queue.push(node.r);
    }
    return order;
  }
  walk(root, kind === 'inorder' && variant === 'inorder_as_preorder' ? 'preorder' : kind);
  return order;
}

const LABELS = { preorder: 'Preorder', inorder: 'Inorder', postorder: 'Postorder', levelorder: 'Level order' };

/**
 * Nodes laid out by in-order position (x) and depth (y), both 0..1, so the
 * picture always reads left-small, right-big, the way a BST is drawn.
 */
export function view(state) {
  const placed = [];
  const edges = [];
  let depth = 0;
  const visit = (node, d, parent) => {
    if (node === null) return;
    depth = Math.max(depth, d);
    visit(node.l, d + 1, node.v);
    placed.push({ v: node.v, d });
    if (parent !== null) edges.push({ from: String(parent), to: String(node.v) });
    visit(node.r, d + 1, node.v);
  };
  visit(state.root, 0, null);

  const marks = {};
  const panels = [];
  if (state.trav !== null) {
    const shown = state.trav.order.slice(0, state.trav.shown);
    for (const v of shown) marks[v] = 'visited';
    if (shown.length > 0) marks[shown.at(-1)] = 'current';
    panels.push({ title: `${LABELS[state.trav.kind]} so far`, kind: 'chips', items: shown.map(String) });
  } else if (state.path.length > 0) {
    for (const v of state.path) marks[v] = 'path';
    marks[state.path.at(-1)] = 'current';
    panels.push({ title: 'Path', kind: 'chips', items: state.path.map(String) });
  }

  const n = placed.length;
  return {
    layout: 'nodes',
    nodes: placed.map((p, i) => ({
      id: String(p.v),
      label: String(p.v),
      x: (i + 0.5) / n,
      y: (p.d + 0.5) / (depth + 1),
      mark: marks[p.v] ?? null,
    })),
    edges,
    panels,
    summary: n === 0 ? 'empty tree' : `tree with ${n} node${n === 1 ? '' : 's'}, root ${state.root.v}`,
  };
}

function requireInt(op, arg) {
  if (!Number.isInteger(arg)) throw new TypeError(`${op} needs a whole number`);
}
