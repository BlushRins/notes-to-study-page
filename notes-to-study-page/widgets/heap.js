// Binary heap widget (min-heap by default, max-heap with order(max)).
// insert and extract set up the fix-up, then each "step" does one swap, so
// you can watch a value sift up or down. Starting a new insert or extract
// first finishes any fix-up still in progress.
// Ops and variants must match widgets/heap.json.

export const id = 'heap';
export const ops = ['order', 'insert', 'extract', 'step'];
export const variants = ['swap_with_wrong_child', 'extract_takes_last'];

/**
 * `items` is the heap as an array (children of i are 2i+1 and 2i+2).
 * `fix` is the sift in progress: which way it moves and where the value is.
 * `swapped` holds the two indexes of the last swap, for highlighting.
 */
export function initial() {
  return { items: [], max: false, fix: null, swapped: null };
}

// True when value a belongs above value b.
const above = (a, b, max) => (max ? a > b : a < b);

export function apply(state, op, arg, variant = null) {
  switch (op) {
    case 'order': {
      if (arg !== 'min' && arg !== 'max') throw new TypeError('order needs min or max');
      if (state.items.length > 0) return { state, result: undefined, error: 'choose min or max before adding values' };
      return { state: { ...state, max: arg === 'max' }, result: `${arg}-heap`, error: undefined };
    }
    case 'insert': {
      if (!Number.isInteger(arg)) throw new TypeError('insert needs a whole number');
      const base = settle(state, variant);
      const items = [...base.items, arg];
      const at = items.length - 1;
      return { state: { ...base, items, fix: at > 0 ? { dir: 'up', at } : null }, result: undefined, error: undefined };
    }
    case 'extract': {
      if (arg !== undefined) throw new TypeError('extract takes no argument');
      const base = settle(state, variant);
      if (base.items.length === 0) return { state: base, result: undefined, error: 'the heap is empty' };
      if (variant === 'extract_takes_last') {
        return { state: { ...base, items: base.items.slice(0, -1) }, result: `removed ${base.items.at(-1)}`, error: undefined };
      }
      const rest = base.items.slice(0, -1);
      if (rest.length > 0) rest[0] = base.items.at(-1);
      return {
        state: { ...base, items: rest, fix: rest.length > 1 ? { dir: 'down', at: 0 } : null },
        result: `removed ${base.items[0]}`,
        error: undefined,
      };
    }
    case 'step':
      if (arg !== undefined) throw new TypeError('step takes no argument');
      return siftOnce(state, variant);
    default:
      throw new RangeError(`heap has no op ${op}`);
  }
}

// One swap of the sift in progress, or "in place" once the value has arrived.
function siftOnce(state, variant) {
  const { items, max, fix } = state;
  if (fix === null) return { state: { ...state, swapped: null }, result: 'already in heap order', error: undefined };
  const i = fix.at;
  let j = null;
  if (fix.dir === 'up') {
    const parent = (i - 1) >> 1;
    if (i > 0 && above(items[i], items[parent], max)) j = parent;
  } else {
    const kids = [2 * i + 1, 2 * i + 2].filter((k) => k < items.length);
    if (kids.length > 0) {
      // Compare with the child that belongs higher up; the mistake picks the other one.
      let pick = kids.length === 2 && above(items[kids[1]], items[kids[0]], max) ? kids[1] : kids[0];
      if (variant === 'swap_with_wrong_child' && kids.length === 2) pick = pick === kids[0] ? kids[1] : kids[0];
      if (above(items[pick], items[i], max)) j = pick;
    }
  }
  if (j === null) {
    return { state: { ...state, fix: null, swapped: null }, result: `${items[i]} is in place`, error: undefined };
  }
  const next = [...items];
  [next[i], next[j]] = [next[j], next[i]];
  const done = fix.dir === 'up' ? j === 0 : 2 * j + 1 >= next.length;
  return {
    state: { ...state, items: next, fix: done ? null : { dir: fix.dir, at: j }, swapped: [i, j] },
    result: `swapped ${items[i]} and ${items[j]}`,
    error: undefined,
  };
}

/** Finish any sift in progress before the next insert or extract. */
function settle(state, variant) {
  let current = state;
  for (let guard = 0; current.fix !== null && guard < 64; guard += 1) {
    current = siftOnce(current, variant).state;
  }
  return { ...current, fix: null, swapped: null };
}

/** The heap drawn as a tree by array position, plus the array itself. */
export function view(state) {
  const { items } = state;
  const depthOf = (i) => Math.floor(Math.log2(i + 1));
  const levels = items.length === 0 ? 1 : depthOf(items.length - 1) + 1;
  const marks = {};
  if (state.swapped) for (const i of state.swapped) marks[i] = 'path';
  if (state.fix) marks[state.fix.at] = 'current';
  const kind = state.max ? 'max' : 'min';
  return {
    layout: 'nodes',
    nodes: items.map((v, i) => {
      const d = depthOf(i);
      const p = i - (2 ** d - 1);
      return { id: `i${i}`, label: String(v), x: (p + 0.5) / 2 ** d, y: (d + 0.5) / levels, mark: marks[i] ?? null };
    }),
    edges: items.slice(1).map((_, k) => ({ from: `i${k >> 1}`, to: `i${k + 1}` })),
    panels: items.length === 0 ? [] : [{
      title: `As an array (${kind}-heap)`,
      kind: 'table',
      header: ['index', ...items.map((_, i) => String(i))],
      rows: [['value', ...items.map(String)]],
    }],
    legend: [['current', 'moving'], ['path', 'just swapped']],
    summary: items.length === 0 ? `empty ${kind}-heap` : `${kind}-heap with ${items.length} values, top ${items[0]}`,
  };
}
