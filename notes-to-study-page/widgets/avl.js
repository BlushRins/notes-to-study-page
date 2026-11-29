// AVL tree widget: insert like a binary search tree, then each "step"
// fixes the lowest unbalanced node with the right rotation (LL, RR, LR or
// RL case). Every node shows its balance factor: height(left) - height(right),
// which must stay -1, 0 or +1. Starting a new insert first finishes any
// rebalancing still in progress.
// Ops and variants must match widgets/avl.json.

export const id = 'avl';
export const ops = ['insert', 'step'];
export const variants = ['rotate_wrong_way', 'single_rotation_for_zigzag'];

/** `root` is a nested { v, l, r } tree; `last` the newest value; `rotated` the values a fix moved. */
export function initial() {
  return { root: null, last: null, rotated: [] };
}

export function height(node) {
  return node === null ? 0 : 1 + Math.max(height(node.l), height(node.r));
}

export function balance(node) {
  return height(node.l) - height(node.r);
}

const rotateRight = (n) => (n.l === null ? n : { ...n.l, r: { ...n, l: n.l.r } });
const rotateLeft = (n) => (n.r === null ? n : { ...n.r, l: { ...n, r: n.r.l } });

export function apply(state, op, arg, variant = null) {
  switch (op) {
    case 'insert': {
      if (!Number.isInteger(arg)) throw new TypeError('insert needs a whole number');
      const base = settle(state, variant);
      let duplicate = false;
      const insert = (node) => {
        if (node === null) return { v: arg, l: null, r: null };
        if (arg === node.v) {
          duplicate = true;
          return node;
        }
        return arg < node.v ? { ...node, l: insert(node.l) } : { ...node, r: insert(node.r) };
      };
      const root = insert(base.root);
      if (duplicate) return { state: base, result: undefined, error: `${arg} is already in the tree` };
      return { state: { root, last: arg, rotated: [] }, result: undefined, error: undefined };
    }
    case 'step': {
      if (arg !== undefined) throw new TypeError('step takes no argument');
      const fixed = fixLowest(state.root, variant);
      if (fixed.done === null) return { state: { ...state, rotated: [] }, result: 'the tree is balanced', error: undefined };
      return { state: { ...state, root: fixed.node, rotated: fixed.done.moved }, result: fixed.done.text, error: undefined };
    }
    default:
      throw new RangeError(`avl has no op ${op}`);
  }
}

// Fix the deepest unbalanced node (children first), one fix per call.
function fixLowest(node, variant) {
  if (node === null) return { node, done: null };
  const left = fixLowest(node.l, variant);
  if (left.done) return { node: { ...node, l: left.node }, done: left.done };
  const right = fixLowest(node.r, variant);
  if (right.done) return { node: { ...node, r: right.node }, done: right.done };
  const b = balance(node);
  if (Math.abs(b) <= 1) return { node, done: null };
  return rebalance(node, b, variant);
}

function rebalance(node, b, variant) {
  const leftHeavy = b > 1;
  const child = leftHeavy ? node.l : node.r;
  const zigzag = leftHeavy ? balance(child) < 0 : balance(child) > 0;
  const kase = leftHeavy ? (zigzag ? 'LR' : 'LL') : (zigzag ? 'RL' : 'RR');
  const moved = [node.v, child.v];
  const turn = (n, toRight) => (toRight ? rotateRight(n) : rotateLeft(n));
  const name = (toRight) => (toRight ? 'right' : 'left');

  if (!zigzag || variant === 'single_rotation_for_zigzag') {
    // Single rotation toward the light side (the mistake turns the other way).
    const toRight = variant === 'rotate_wrong_way' ? !leftHeavy : leftHeavy;
    const turned = turn(node, toRight);
    if (turned === node) {
      return { node, done: { text: `can't rotate ${name(toRight)} at ${node.v}: no child on that side`, moved } };
    }
    return { node: turned, done: { text: `${name(toRight)} rotation at ${node.v} (${kase} case)`, moved } };
  }
  // Double rotation: first the child the other way, then the node.
  const grandchild = leftHeavy ? child.r : child.l;
  moved.push(grandchild.v);
  const fixedChild = turn(child, !leftHeavy);
  const turned = turn(leftHeavy ? { ...node, l: fixedChild } : { ...node, r: fixedChild }, leftHeavy);
  return {
    node: turned,
    done: { text: `${name(!leftHeavy)} rotation at ${child.v}, then ${name(leftHeavy)} rotation at ${node.v} (${kase} case)`, moved },
  };
}

/** Finish rebalancing before the next insert (bounded, since a mistake can keep the tree unbalanced). */
function settle(state, variant) {
  let root = state.root;
  for (let guard = 0; guard < 32; guard += 1) {
    const fixed = fixLowest(root, variant);
    if (fixed.done === null || fixed.node === root) break;
    root = fixed.node;
  }
  return { ...state, root, rotated: [] };
}

/** BST layout with each node's balance factor shown under it. */
export function view(state) {
  const placed = [];
  const edges = [];
  let depth = 0;
  const walk = (node, d, parent) => {
    if (node === null) return;
    depth = Math.max(depth, d);
    walk(node.l, d + 1, node.v);
    placed.push({ node, d });
    if (parent !== null) edges.push({ from: String(parent), to: String(node.v) });
    walk(node.r, d + 1, node.v);
  };
  walk(state.root, 0, null);

  const n = placed.length;
  const unbalanced = placed.filter((p) => Math.abs(balance(p.node)) > 1).map((p) => p.node.v);
  return {
    layout: 'nodes',
    nodes: placed.map((p, i) => {
      const b = balance(p.node);
      let mark = null;
      if (state.rotated.includes(p.node.v)) mark = 'path';
      if (unbalanced.includes(p.node.v)) mark = 'frontier';
      if (p.node.v === state.last && !mark) mark = 'current';
      return {
        id: String(p.node.v),
        label: String(p.node.v),
        note: b > 0 ? `+${b}` : String(b),
        x: (i + 0.5) / n,
        y: (p.d + 0.5) / (depth + 1),
        mark,
      };
    }),
    edges,
    panels: [{
      title: 'Rule',
      kind: 'lines',
      items: ['balance = height(left) - height(right)', 'every node must stay at -1, 0 or +1'],
    }],
    legend: [['current', 'newest'], ['frontier', 'unbalanced'], ['path', 'just rotated']],
    summary: n === 0
      ? 'empty AVL tree'
      : `AVL tree with ${n} nodes, root ${state.root.v}${unbalanced.length ? `, unbalanced at ${unbalanced.join(', ')}` : ', balanced'}`,
  };
}
