// node --test: lib/core.js
import { test } from 'node:test';
import assert from 'node:assert/strict';

import {
  ANSWERS,
  EMPTY,
  correctionMode,
  firstDivergence,
  photoTransform,
  predictChoices,
  runOps,
} from '../notes-to-study-page/lib/core.js';
import * as stack from '../notes-to-study-page/widgets/stack.js';

const manifest = { variants: { peek_removes_top: { claim: 'peek removes the top item' } } };
const playable = { line: 3, variant: 'peek_removes_top', ops: [{ op: 'push', arg: 3 }, { op: 'peek' }] };

test('correctionMode: no answer only asks', () => {
  assert.equal(correctionMode(playable, manifest, undefined), 'ask');
  assert.equal(correctionMode(playable, manifest, null), 'ask');
});

test('correctionMode: Yes animates only a known variant with ops', () => {
  assert.equal(correctionMode(playable, manifest, ANSWERS.YES), 'animate');
  assert.equal(correctionMode({ ...playable, variant: 'unknown' }, manifest, ANSWERS.YES), 'text');
  assert.equal(correctionMode({ ...playable, ops: [] }, manifest, ANSWERS.YES), 'text');
  assert.equal(correctionMode(playable, null, ANSWERS.YES), 'text', 'no widget means nothing is animated');
});

test('correctionMode: Yes without a playable mistake shows unverified steps when present', () => {
  const withSteps = { line: 2, unverified_steps: [{ items: [3] }] };
  assert.equal(correctionMode(withSteps, manifest, ANSWERS.YES), 'steps');
  assert.equal(correctionMode({ line: 2, unverified_steps: [] }, manifest, ANSWERS.YES), 'text');
  assert.equal(correctionMode({ line: 2 }, manifest, ANSWERS.YES), 'text');
});

test('correctionMode: "right words, wrong meaning" never animates', () => {
  assert.equal(correctionMode(playable, manifest, ANSWERS.WRONG_MEANING), 'text');
});

test('correctionMode: No means misread', () => {
  assert.equal(correctionMode(playable, manifest, ANSWERS.NO), 'misread');
});

test('correctionMode: an unknown answer is a bug, not a silent default', () => {
  assert.throws(() => correctionMode(playable, manifest, 'maybe'), TypeError);
});

// Parse a CSS transform made of rotate()/scaleX()/scaleY() into a 2x2 matrix,
// with CSS order (the rightmost function applies first) and y pointing down.
function cssMatrix(css) {
  let m = [[1, 0], [0, 1]];
  if (css === 'none') return m;
  for (const [, fn, raw] of css.matchAll(/(rotate|scaleX|scaleY)\(([^)]+)\)/g)) {
    let f;
    if (fn === 'rotate') {
      const rad = (parseFloat(raw) * Math.PI) / 180;
      f = [[Math.cos(rad), -Math.sin(rad)], [Math.sin(rad), Math.cos(rad)]];
    } else if (fn === 'scaleX') f = [[parseFloat(raw), 0], [0, 1]];
    else f = [[1, 0], [0, parseFloat(raw)]];
    m = [
      [m[0][0] * f[0][0] + m[0][1] * f[1][0], m[0][0] * f[0][1] + m[0][1] * f[1][1]],
      [m[1][0] * f[0][0] + m[1][1] * f[1][0], m[1][0] * f[0][1] + m[1][1] * f[1][1]],
    ];
  }
  return m.map((row) => row.map((v) => Math.round(v) + 0)); // + 0 turns -0 into 0
}

test('photoTransform: each EXIF orientation maps stored pixels to upright', () => {
  // Expected point mappings (x, y) -> upright, matching ImageMagick -auto-orient.
  const expected = {
    1: [[1, 0], [0, 1]], // as stored
    2: [[-1, 0], [0, 1]], // mirror left-right
    3: [[-1, 0], [0, -1]], // rotate 180
    4: [[1, 0], [0, -1]], // mirror top-bottom
    5: [[0, 1], [1, 0]], // transpose: (x, y) -> (y, x)
    6: [[0, -1], [1, 0]], // rotate 90 clockwise
    7: [[0, -1], [-1, 0]], // transverse: (x, y) -> (-y, -x)
    8: [[0, 1], [-1, 0]], // rotate 90 counterclockwise
  };
  for (const [orientation, matrix] of Object.entries(expected)) {
    const { css, swap } = photoTransform(Number(orientation));
    assert.deepEqual(cssMatrix(css), matrix, `orientation ${orientation}: ${css}`);
    assert.equal(swap, Number(orientation) >= 5, `orientation ${orientation} swap`);
  }
});

test('photoTransform: unknown orientation shows the photo as stored', () => {
  assert.deepEqual(photoTransform(0), { css: 'none', swap: false });
  assert.deepEqual(photoTransform(undefined), { css: 'none', swap: false });
});

test('predictChoices: scene values in first-seen order, plus "empty" when it can be the answer', () => {
  assert.deepEqual(predictChoices('value', [3, 7, 3, 9]), ['3', '7', '9']);
  assert.deepEqual(predictChoices('value_or_empty', [3, 7]), ['3', '7', EMPTY]);
  assert.throws(() => predictChoices('colour', [1]), TypeError);
});

test('runOps: one snapshot per step, earlier snapshots unchanged', () => {
  const steps = runOps(stack, [
    { op: 'push', arg: 3, line: 2 },
    { op: 'push', arg: 7, line: 2 },
    { op: 'pop', line: 3 },
  ]);
  assert.deepEqual(steps.map((s) => s.state.items), [[3], [3, 7], [3]]);
  assert.equal(steps[2].result, 7);
  assert.equal(steps[2].line, 3);
});

test('runOps: rejects a variant the widget does not have', () => {
  assert.throws(() => runOps(stack, [{ op: 'pop' }], 'no_such_mistake'), RangeError);
});

test('firstDivergence: finds where a mistake first shows', () => {
  const ops = [{ op: 'push', arg: 3 }, { op: 'push', arg: 7 }, { op: 'peek' }, { op: 'pop' }];
  const correct = runOps(stack, ops);
  const mistake = runOps(stack, ops, 'peek_removes_top');
  assert.equal(firstDivergence(correct, mistake), 2);
  assert.equal(firstDivergence(correct, runOps(stack, ops)), -1);
});
