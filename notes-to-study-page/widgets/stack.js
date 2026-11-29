// Stack widget: last in, first out.
// Ops and variants must match widgets/stack.json; tests/widgets.test.js
// fails when they drift apart.

export const id = 'stack';
export const ops = ['push', 'pop', 'peek'];
export const variants = ['peek_removes_top', 'pop_removes_bottom'];

/** An empty stack. `items[items.length - 1]` is the top. */
export function initial() {
  return { items: [] };
}

/**
 * Apply one op and return { state, result, error } without changing `state`.
 * Popping or peeking an empty stack is an underflow: the state stays the same.
 * `variant` plays a known mistake instead of the correct behavior.
 */
export function apply(state, op, arg, variant = null) {
  const items = state.items;
  switch (op) {
    case 'push':
      if (!Number.isInteger(arg)) throw new TypeError('push needs a whole number');
      return { state: { items: [...items, arg] }, result: undefined, error: undefined };
    case 'pop':
      if (items.length === 0) return underflow(state);
      if (variant === 'pop_removes_bottom') {
        return { state: { items: items.slice(1) }, result: items[0], error: undefined };
      }
      return { state: { items: items.slice(0, -1) }, result: items.at(-1), error: undefined };
    case 'peek':
      if (items.length === 0) return underflow(state);
      if (variant === 'peek_removes_top') {
        return { state: { items: items.slice(0, -1) }, result: items.at(-1), error: undefined };
      }
      return { state, result: items.at(-1), error: undefined };
    default:
      throw new RangeError(`stack has no op ${op}`);
  }
}

/**
 * What the page draws for a state: a column of cells, top of the stack first.
 * Pure data, so the page's one generic renderer can draw any widget.
 */
export function view(state) {
  return { layout: 'column', cells: [...state.items].reverse().map(String), topLabel: 'top' };
}

function underflow(state) {
  return { state, result: undefined, error: 'underflow' };
}
