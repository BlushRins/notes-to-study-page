// Pure logic shared by every study page. No DOM access, so node:test can
// import this file directly and the page runs the same file unchanged
// through its import map (eng review D3).

/** The answers a student can give on a correction card. */
export const ANSWERS = Object.freeze({
  YES: 'yes',
  NO: 'no',
  WRONG_MEANING: 'wrong_meaning',
});

/**
 * Decide what a correction card shows (premise 3, eng review D6).
 *
 *   ask      no answer yet: only the "is this what you meant?" question
 *   animate  Yes, and the widget knows this mistake (variant) and has ops to play
 *   steps    Yes, no playable mistake, but the lesson has unverified steps
 *   text     Yes with nothing to play, or "right words, wrong meaning"
 *   misread  No: the AI misread the line, so nothing is corrected
 *
 * The build has already checked that variant ids and ops are valid
 * (lesson.py rules 3 and 4), so this only decides which view to show.
 */
export function correctionMode(correction, manifest, answer) {
  if (answer === undefined || answer === null) return 'ask';
  if (answer === ANSWERS.NO) return 'misread';
  if (answer === ANSWERS.WRONG_MEANING) return 'text';
  if (answer !== ANSWERS.YES) throw new TypeError(`unknown answer: ${answer}`);

  const playable =
    manifest != null &&
    typeof correction.variant === 'string' &&
    Object.hasOwn(manifest.variants ?? {}, correction.variant) &&
    Array.isArray(correction.ops) &&
    correction.ops.length > 0;
  if (playable) return 'animate';
  if (Array.isArray(correction.unverified_steps) && correction.unverified_steps.length > 0) return 'steps';
  return 'text';
}

// EXIF orientation → the CSS transform that shows the photo upright.
// CSS applies the rightmost function first. Values follow the EXIF spec
// (and ImageMagick's -auto-orient): 5 is transpose, 7 is transverse.
const ORIENTATION_CSS = Object.freeze({
  1: 'none',
  2: 'scaleX(-1)',
  3: 'rotate(180deg)',
  4: 'scaleY(-1)',
  5: 'scaleX(-1) rotate(90deg)',
  6: 'rotate(90deg)',
  7: 'rotate(90deg) scaleX(-1)',
  8: 'rotate(270deg)',
});

/**
 * How to display a photo whose EXIF orientation tag was removed at ingest.
 * `swap` is true when the upright photo's width and height are swapped
 * compared with the stored pixels. Unknown values display as stored.
 */
export function photoTransform(orientation) {
  const css = ORIENTATION_CSS[orientation] ?? 'none';
  return { css, swap: css !== 'none' && orientation >= 5 };
}

/** The word shown for an empty structure in predict mode. */
export const EMPTY = 'empty';

/**
 * Answer chips for a predict question: the scene's own values, in the order
 * they first appear, plus "empty" when the answer can be an empty structure.
 */
export function predictChoices(answerKind, sceneValues) {
  const seen = [];
  for (const value of sceneValues) {
    const chip = String(value);
    if (!seen.includes(chip)) seen.push(chip);
  }
  if (answerKind === 'value_or_empty') seen.push(EMPTY);
  else if (answerKind !== 'value') throw new TypeError(`unknown answer kind: ${answerKind}`);
  return seen;
}

/**
 * Play ops on a widget from its starting state. Returns one step per op:
 * { op, arg, line, state, result, error }. `variant` plays a known mistake
 * instead of the correct behavior. Widgets never mutate a state they were
 * given, so every step keeps its own snapshot for step-through.
 */
export function runOps(widget, ops, variant = null) {
  if (variant !== null && !widget.variants.includes(variant)) {
    throw new RangeError(`${widget.id} has no variant ${variant}`);
  }
  let state = widget.initial();
  const steps = [];
  for (const { op, arg, line } of ops) {
    const outcome = widget.apply(state, op, arg, variant);
    state = outcome.state;
    steps.push({ op, arg, line, state, result: outcome.result, error: outcome.error });
  }
  return steps;
}

/**
 * Index of the first step where two runs differ in state, result or error;
 * -1 when they never differ. Mistake-run lights up the student's line there.
 */
export function firstDivergence(stepsA, stepsB) {
  const length = Math.min(stepsA.length, stepsB.length);
  for (let i = 0; i < length; i += 1) {
    const a = stepsA[i];
    const b = stepsB[i];
    if (
      JSON.stringify(a.state) !== JSON.stringify(b.state) ||
      a.result !== b.result ||
      a.error !== b.error
    ) {
      return i;
    }
  }
  return stepsA.length === stepsB.length ? -1 : length;
}
