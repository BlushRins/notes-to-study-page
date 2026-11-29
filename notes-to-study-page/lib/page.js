// Screen wiring for a study page. The build already wrote your photo, your
// lines, the fill-ins and the correction questions as plain HTML (eng review
// D5), so the page is readable even if this script never runs. This file
// only adds what needs JavaScript: line highlights, layer toggles, the
// correction answers, mistake-run, the "not what I wrote" boxes and the
// hands-on widget. All note text is inserted with textContent.

import { ANSWERS, correctionMode, firstDivergence, photoTransform, runOps } from 'core';

export async function start() {
  const data = JSON.parse(document.getElementById('lesson-data').textContent);
  const widget = data.manifest ? await import('widget') : null;
  const opLines = lineForEachOp(data.lesson.scenes ?? []);

  setUpPhoto(data.orientation);
  setUpLineLinks();
  setUpToggles();
  setUpFidelity();
  setUpCorrections(data, widget);
  if (widget) setUpWidget(data, widget, opLines);
  else document.getElementById('widget-root').replaceChildren(
    el('p', { class: 'hint' }, 'No hands-on widget for this topic yet, so there is nothing to try here.'),
  );
  document.documentElement.dataset.ready = 'true';
}

// ------------------------------------------------------------------ helpers

function el(tag, attrs = {}, ...children) {
  const node = document.createElement(tag);
  for (const [key, value] of Object.entries(attrs)) {
    if (value === false || value == null) continue;
    if (key === 'class') node.className = value;
    else if (key.startsWith('on')) node.addEventListener(key.slice(2), value);
    else node.setAttribute(key, value === true ? '' : value);
  }
  for (const child of children) {
    if (child == null) continue;
    node.append(typeof child === 'string' ? document.createTextNode(child) : child);
  }
  return node;
}

function describe(step) {
  if (step.op === 'step') return 'next step';
  const name = step.op.replaceAll('_', ' ');
  return step.arg === undefined ? `${name}()` : `${name}(${step.arg})`;
}

function outcomeText(step) {
  if (step.error === 'underflow') return `underflow (nothing to ${step.op})`;
  if (step.error) return step.error;
  if (typeof step.result === 'number') return `returned ${step.result}`;
  return step.result ?? '';
}

const SVG_NS = 'http://www.w3.org/2000/svg';

function svg(tag, attrs = {}, ...children) {
  const node = document.createElementNS(SVG_NS, tag);
  for (const [key, value] of Object.entries(attrs)) node.setAttribute(key, value);
  for (const child of children) node.append(typeof child === 'string' ? document.createTextNode(child) : child);
  return node;
}

const opLabel = (op) => op.replaceAll('_', ' ');
const round1 = (value) => Math.round(value * 10) / 10;

// What each highlight means, unless a widget names its own (view.legend).
const DEFAULT_LEGEND = [['current', 'now'], ['visited', 'visited'], ['frontier', 'waiting'], ['path', 'path']];

// Free play lights up the first line where your notes use the same op.
function lineForEachOp(scenes) {
  const lines = {};
  for (const scene of scenes) {
    for (const op of scene.ops) {
      if (!(op.op in lines)) lines[op.op] = op.line;
    }
  }
  return lines;
}

// ------------------------------------------------------------------- photo

function setUpPhoto(orientation) {
  const frame = document.querySelector('.photo-frame');
  if (!frame) return;
  const img = frame.querySelector('img');
  const place = () => {
    const { css, swap } = photoTransform(orientation);
    if (css !== 'none') {
      const width = img.naturalWidth;
      const height = img.naturalHeight;
      const [shownW, shownH] = swap ? [height, width] : [width, height];
      frame.style.aspectRatio = `${shownW} / ${shownH}`;
      img.classList.add('turned');
      img.style.width = swap ? `${(shownH / shownW) * 100}%` : '100%';
      img.style.transform = `translate(-50%, -50%) ${css}`;
    }
    for (const box of frame.querySelectorAll('.box')) box.hidden = false;
  };
  if (img.complete && img.naturalWidth) place();
  else img.addEventListener('load', place, { once: true });
}

// --------------------------------------------------------- linked lines

export function highlightLine(number) {
  for (const node of document.querySelectorAll('.line.lit, .box.lit')) node.classList.remove('lit');
  if (number == null) return;
  for (const node of document.querySelectorAll(`.line[data-line="${number}"], .box[data-line="${number}"]`)) {
    node.classList.add('lit');
  }
}

function setUpLineLinks() {
  for (const node of document.querySelectorAll('.line, .box')) {
    node.addEventListener('click', (event) => {
      if (event.target.closest('button, textarea')) return;
      highlightLine(Number(node.dataset.line));
    });
  }
}

// ---------------------------------------------------------- layer toggles

function setUpToggles() {
  const toggles = document.querySelector('.toggles');
  toggles.hidden = false;
  for (const box of toggles.querySelectorAll('input[data-layer]')) {
    box.addEventListener('change', () => {
      document.body.classList.toggle(`hide-${box.dataset.layer}`, !box.checked);
    });
  }
}

// ------------------------------------------- "not what I wrote" (fidelity)

function setUpFidelity() {
  for (const line of document.querySelectorAll('.line')) {
    const holder = el('div', { class: 'fidelity' });
    const area = el('textarea', {
      'aria-label': `What you actually wrote on line ${line.dataset.line}`,
      placeholder: 'Type what you actually wrote. Stays in this page only.',
      hidden: true,
    });
    holder.append(
      el('button', {
        type: 'button',
        onclick: () => { area.hidden = !area.hidden; if (!area.hidden) area.focus(); },
      }, 'Not what I wrote'),
      area,
    );
    line.append(holder);
  }
}

// ------------------------------------------------------------ corrections

function setUpCorrections(data, widget) {
  const corrections = data.lesson.corrections ?? [];
  for (const card of document.querySelectorAll('.correction')) {
    const correction = corrections[Number(card.dataset.correction)];
    const answers = card.querySelector('.answers');
    const fix = card.querySelector('.fix');
    const extra = card.querySelector('.extra');
    answers.hidden = false;

    const show = (answer) => {
      const mode = correctionMode(correction, data.manifest, answer);
      fix.hidden = !['animate', 'steps', 'text'].includes(mode);
      extra.replaceChildren();
      highlightLine(correction.line);
      if (mode === 'animate') extra.append(mistakeRun(correction, data.manifest, widget));
      if (mode === 'steps') extra.append(unverifiedSteps(correction.unverified_steps));
      if (mode === 'misread') extra.append(misreadNote(correction.line));
      for (const button of answers.querySelectorAll('button')) {
        button.setAttribute('aria-pressed', String(button.dataset.answer === answer));
      }
    };
    for (const [answer, label] of [
      [ANSWERS.YES, "Yes, that's what I wrote"],
      [ANSWERS.NO, 'No, you misread it'],
      [ANSWERS.WRONG_MEANING, 'Right words, wrong meaning'],
    ]) {
      answers.append(el('button', { type: 'button', 'data-answer': answer, onclick: () => show(answer) }, label));
    }
  }
}

function misreadNote(line) {
  return el('div', { class: 'misread' },
    el('p', {}, "Misread. I won't correct this line."),
    el('textarea', {
      'aria-label': `What you actually wrote on line ${line}`,
      placeholder: 'Type what you actually wrote. Stays in this page only.',
    }),
  );
}

function unverifiedSteps(states) {
  return el('div', { class: 'unverified' },
    el('strong', {}, 'Unverified demo. '),
    'These steps were written by the AI and not checked by a tested widget.',
    el('ol', {}, ...states.map((state) => el('li', {}, JSON.stringify(state)))),
  );
}

// Your version (the mistake) and the correct version, step by step, side by side.
function mistakeRun(correction, manifest, widget) {
  const yours = runOps(widget, correction.ops, correction.variant);
  const correct = runOps(widget, correction.ops);
  const differ = firstDivergence(correct, yours);
  const claim = manifest.variants[correction.variant].claim;
  let index = differ === -1 ? correct.length - 1 : differ;

  const label = el('span', { class: 'step-label' });
  const note = el('p', { class: 'hint' });
  const yoursBox = el('div');
  const correctBox = el('div');
  const render = () => {
    label.textContent = `Step ${index + 1} of ${correct.length}: ${describe(correct[index])}`;
    note.textContent = index === differ
      ? `This is where they first differ, because of the mistake "${claim}".`
      : '';
    drawRun(yoursBox, widget, yours[index], index === differ);
    drawRun(correctBox, widget, correct[index], index === differ);
    highlightLine(correct[index].line ?? correction.line);
  };
  const controls = el('div', { class: 'controls' },
    el('button', { type: 'button', 'aria-label': 'Previous step', onclick: () => { index = Math.max(0, index - 1); render(); } }, '◀'),
    el('button', { type: 'button', 'aria-label': 'Next step', onclick: () => { index = Math.min(correct.length - 1, index + 1); render(); } }, '▶'),
    label,
  );
  const panel = el('div', { class: 'mistake-run' },
    el('h3', {}, 'Watch the difference'),
    controls,
    el('div', { class: 'runs' },
      el('div', {}, el('h4', {}, 'Your version'), yoursBox),
      el('div', {}, el('h4', {}, 'Correct'), correctBox),
    ),
    note,
  );
  render();
  return panel;
}

function drawRun(box, widget, step, differs) {
  const shape = structure(widget.view(step.state), { compact: true });
  shape.classList.toggle('differs', differs);
  const outcome = outcomeText(step);
  box.replaceChildren(shape, el('p', { class: step.error ? 'outcome error' : 'outcome' }, outcome));
}

// ----------------------------------------------------------------- widget

function structure(view, { compact = false } = {}) {
  if (view.layout === 'nodes') return nodeLink(view, compact);
  const box = el('div', { class: `structure ${view.layout}`, role: 'img' });
  if (view.cells.length === 0) {
    box.append(el('span', { class: 'empty' }, 'empty'));
    box.setAttribute('aria-label', 'empty');
    return box;
  }
  view.cells.forEach((cell, i) => box.append(el('div', { class: i === 0 ? 'cell first' : 'cell' }, cell)));
  box.setAttribute('aria-label', `${view.topLabel ?? 'first'}: ${view.cells.join(', ')}`);
  return box;
}

// Trees and graphs: nodes and edges as an SVG picture, then the widget's
// panels (visit order, queue or stack, adjacency list, matrix).
// `compact` draws a smaller picture with bigger nodes, for the side-by-side
// mistake replay where two pictures share one column.
function nodeLink(view, compact = false) {
  const width = compact ? 200 : 360;
  const height = compact ? 160 : 240;
  const pad = compact ? 22 : 26;
  const radius = compact ? 15 : 17;
  const box = el('div', { class: 'structure nodes' });
  if (view.nodes.length === 0) {
    box.append(el('span', { class: 'empty' }, view.summary));
  } else {
    const at = Object.fromEntries(view.nodes.map((n) => [n.id, [pad + n.x * (width - 2 * pad), pad + n.y * (height - 2 * pad)]]));
    const legend = view.legend ?? DEFAULT_LEGEND;
    const meaning = Object.fromEntries(legend);
    const joiner = view.directed ? '→' : '-';
    // Nodes are circles that widen into ellipses for long labels like "jacket" or "-150".
    const halfWidth = Object.fromEntries(view.nodes.map((n) => [n.id, Math.max(radius, String(n.label).length * 4.4 + 6)]));
    const marked = [
      ...view.nodes.filter((n) => n.mark).map((n) => `${n.label} ${n.mark}`),
      ...view.edges.filter((e) => e.mark).map((e) => `${e.from}${joiner}${e.to}: ${meaning[`edge-${e.mark}`] ?? e.mark}`),
    ];
    const picture = svg('svg', {
      viewBox: `0 0 ${width} ${height}`,
      role: 'img',
      'aria-label': [view.summary, ...marked].join('; '),
    });
    const labels = [];
    for (const edge of view.edges) {
      const [x1, y1] = at[edge.from];
      const [x2, y2] = at[edge.to];
      const kind = edge.mark ? ` ${edge.mark}` : '';
      if (view.directed) {
        // Stop the line at the target's outline and put an arrowhead there.
        const length = Math.hypot(x2 - x1, y2 - y1) || 1;
        const [ux, uy] = [(x2 - x1) / length, (y2 - y1) / length];
        const reach = 1 / Math.hypot(ux / halfWidth[edge.to], uy / radius);
        const [tipX, tipY] = [x2 - ux * reach, y2 - uy * reach];
        const [baseX, baseY] = [tipX - ux * 9, tipY - uy * 9];
        const corners = [[tipX, tipY], [baseX - uy * 5, baseY + ux * 5], [baseX + uy * 5, baseY - ux * 5]];
        picture.append(
          svg('line', { class: `edge${kind}`, x1, y1, x2: round1(baseX), y2: round1(baseY) }),
          svg('polygon', { class: `arrow${kind}`, points: corners.map((p) => p.map(round1).join(',')).join(' ') }),
        );
      } else {
        picture.append(svg('line', { class: `edge${kind}`, x1, y1, x2, y2 }));
      }
      // A weight sits a little before the middle, so two edges that cross
      // in the middle don't put their weights on the same spot.
      if (edge.label !== undefined) {
        labels.push(svg('text', { class: 'edge-label', x: round1(x1 + (x2 - x1) * 0.42), y: round1(y1 + (y2 - y1) * 0.42) }, String(edge.label)));
      }
    }
    picture.append(...labels);
    for (const node of view.nodes) {
      const [cx, cy] = at[node.id];
      const group = svg('g', { class: `node ${node.mark ?? ''}`.trim() },
        svg('ellipse', { cx, cy, rx: round1(halfWidth[node.id]), ry: radius }),
        svg('text', { x: cx, y: cy }, node.label),
      );
      // A small note under the node, such as an AVL balance factor.
      if (node.note) group.append(svg('text', { class: 'note', x: cx, y: cy + radius + 10 }, node.note));
      picture.append(group);
    }
    box.append(picture);
    if (!compact && legend.length > 0) {
      box.append(el('p', { class: 'legend', 'aria-hidden': 'true' },
        ...legend.map(([mark, text]) => el('span', { class: `key ${mark}` }, text))));
    }
  }
  // Small replay pictures keep only the panels that change step to step.
  const panels = (view.panels ?? []).filter((panel) => !compact || panel.kind === 'chips');
  for (const panel of panels) box.append(panelBlock(panel));
  return box;
}

function panelBlock(panel) {
  const block = el('div', { class: 'panel-block' }, el('h4', {}, panel.title));
  if (panel.kind === 'chips') {
    const items = panel.items.length > 0 ? panel.items.map((item) => el('span', { class: 'chip' }, item)) : [el('span', { class: 'empty' }, 'empty')];
    block.append(el('div', { class: 'chips' }, ...items));
  } else if (panel.kind === 'lines') {
    block.append(el('ul', { class: 'lines-list' }, ...panel.items.map((item) => el('li', {}, item))));
  } else if (panel.kind === 'table') {
    block.append(el('table', { class: 'matrix' },
      el('thead', {}, el('tr', {}, ...panel.header.map((h) => el('th', { scope: 'col' }, h)))),
      el('tbody', {}, ...panel.rows.map((row) => el('tr', {},
        el('th', { scope: 'row' }, row[0]),
        ...row.slice(1).map((cell) => el('td', {}, cell)),
      ))),
    ));
  }
  return block;
}

function setUpWidget(data, widget, opLines) {
  const root = document.getElementById('widget-root');
  root.replaceChildren();
  const scenes = data.lesson.scenes ?? [];
  if (scenes.length > 0) root.append(sceneSection(scenes, widget));
  root.append(freePlay(data.manifest, widget, opLines));
}

// Step through the examples from your notes; each step lights up its line.
function sceneSection(scenes, widget) {
  let sceneIndex = 0;
  let steps = runOps(widget, scenes[0].ops);
  let index = 0;
  const label = el('span', { class: 'step-label' });
  const view = el('div');
  const render = () => {
    const step = steps[index];
    label.textContent = `Step ${index + 1} of ${steps.length}: ${describe(step)}`;
    view.replaceChildren(structure(widget.view(step.state)), el('p', { class: step.error ? 'outcome error' : 'outcome' }, outcomeText(step)));
    highlightLine(step.line);
  };
  const go = (delta) => { index = Math.min(steps.length - 1, Math.max(0, index + delta)); render(); };
  const picker = scenes.length > 1
    ? el('div', { class: 'controls' }, ...scenes.map((scene, i) => el('button', {
      type: 'button',
      onclick: () => { sceneIndex = i; steps = runOps(widget, scenes[sceneIndex].ops); index = 0; render(); },
    }, `Example ${i + 1}`)))
    : null;
  const section = el('div', { class: 'scenes' },
    el('h3', {}, 'Example from your notes'),
    picker,
    el('div', { class: 'controls' },
      el('button', { type: 'button', 'aria-label': 'Previous step', onclick: () => go(-1) }, '◀'),
      el('button', { type: 'button', 'aria-label': 'Next step', onclick: () => go(1) }, '▶'),
      label,
    ),
    view,
  );
  document.addEventListener('keydown', (event) => {
    if (event.target.closest('input, textarea')) return;
    if (event.key === 'ArrowLeft') go(-1);
    if (event.key === 'ArrowRight') go(1);
  });
  render();
  return section;
}

// Try your own values. Each op lights up the line in your notes that uses it.
function freePlay(manifest, widget, opLines) {
  let state = widget.initial();
  const input = el('input', {
    type: 'text',
    value: manifest.input.default,
    placeholder: manifest.input.hint,
    'aria-label': `Value: ${manifest.input.hint}`,
    autocomplete: 'off',
    spellcheck: 'false',
  });
  const view = el('div');
  const outcome = el('p', { class: 'outcome', 'aria-live': 'polite' });
  const draw = () => view.replaceChildren(structure(widget.view(state)));
  const run = (op) => {
    const kind = manifest.ops[op].arg;
    const arg = kind === 'none' ? undefined : parseArg(kind, input.value);
    if (arg === null) {
      outcome.className = 'outcome error';
      outcome.textContent = `${opLabel(op)} needs ${ARG_HELP[kind]}`;
      return;
    }
    const step = widget.apply(state, op, arg);
    state = step.state;
    outcome.className = step.error ? 'outcome error' : 'outcome';
    outcome.textContent = [describe({ op, arg }), outcomeText({ ...step, op })].filter(Boolean).join(' → ');
    draw();
    highlightLine(opLines[op] ?? null);
  };
  const buttons = Object.keys(manifest.ops).map((op) => el('button', { type: 'button', onclick: () => run(op) }, opLabel(op)));
  const reset = el('button', { type: 'button', onclick: () => { state = widget.initial(); outcome.textContent = ''; draw(); } }, 'Reset');
  draw();
  return el('div', { class: 'free-play' },
    el('h3', {}, 'Try your own values'),
    el('div', { class: 'controls' }, input, ...buttons, reset),
    view,
    outcome,
  );
}

const ARG_HELP = {
  int: 'a whole number',
  label: 'a node name like A',
  edge: 'an edge like A-B',
  weighted_edge: 'an edge with a weight like A-B:4',
};
const ARG_PATTERNS = {
  int: /^-?[0-9]+$/,
  label: /^[A-Za-z0-9]{1,8}$/,
  edge: /^[A-Za-z0-9]{1,8}-[A-Za-z0-9]{1,8}$/,
  weighted_edge: /^[A-Za-z0-9]{1,8}-[A-Za-z0-9]{1,8}:-?[0-9]{1,3}$/,
};

// Free-play text → an op argument, or null when it doesn't fit the op.
function parseArg(kind, raw) {
  const text = raw.trim();
  if (!ARG_PATTERNS[kind].test(text)) return null;
  return kind === 'int' ? Number(text) : text;
}
