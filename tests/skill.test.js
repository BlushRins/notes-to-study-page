// node --test: the box table in references/lesson-format.md turns a box the
// same way the page turns the photo (photoTransform in lib/core.js), so boxes
// Claude measures on a sideways photo land on the right lines.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import { photoTransform } from '../notes-to-study-page/lib/core.js';

const doc = readFileSync(new URL('../notes-to-study-page/references/lesson-format.md', import.meta.url), 'utf8');

// | orientation | The page ... | box x | box y | box w | box h |
const table = Object.fromEntries(
  [...doc.matchAll(/^\| ([1-8]) \|[^|]+\|([^|]+)\|([^|]+)\|([^|]+)\|([^|]+)\|$/gm)].map(([, orientation, ...cells]) => [
    orientation,
    cells.map((cell) => new Function('x', 'y', 'w', 'h', `return ${cell.trim()};`)),
  ]),
);

// Where a point of the stored photo ends up on the upright one. Points are
// fractions measured from the middle, y pointing down; CSS applies the
// rightmost function first.
function turn(css, [a, b]) {
  const steps = css === 'none' ? [] : css.match(/\w+\([^)]*\)/g).reverse();
  for (const step of steps) {
    if (step === 'scaleX(-1)') a = -a;
    else if (step === 'scaleY(-1)') b = -b;
    else {
      const degrees = /^rotate\((\d+)deg\)$/.exec(step);
      assert.ok(degrees, `unexpected transform ${step}`);
      for (let i = 0; i < Number(degrees[1]) / 90; i += 1) [a, b] = [-b, a]; // a quarter turn clockwise
    }
  }
  return [a, b];
}

const round = (value) => Math.round(value * 1e9) / 1e9;

test('the box table has a row for every orientation', () => {
  assert.deepEqual(Object.keys(table), ['1', '2', '3', '4', '5', '6', '7', '8']);
});

test('the box table turns boxes the way the page turns the photo', () => {
  const box = { x: 0.1, y: 0.2, w: 0.3, h: 0.05 };
  for (const [orientation, formulas] of Object.entries(table)) {
    const { css } = photoTransform(Number(orientation));
    const [[x1, y1], [x2, y2]] = [[box.x, box.y], [box.x + box.w, box.y + box.h]]
      .map(([u, v]) => turn(css, [u - 0.5, v - 0.5]).map((c) => c + 0.5));
    const expected = [Math.min(x1, x2), Math.min(y1, y2), Math.abs(x2 - x1), Math.abs(y2 - y1)].map(round);
    const actual = formulas.map((formula) => round(formula(box.x, box.y, box.w, box.h)));
    assert.deepEqual(actual, expected, `orientation ${orientation} (${css})`);
  }
});
