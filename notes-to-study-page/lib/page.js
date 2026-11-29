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
  return step.arg === undefined ? `${step.op}()` : `${step.op}(${step.arg})`;
}

function outcomeText(step) {
  if (step.error) return `${step.error} (nothing to ${step.op})`;
  if (step.result !== undefined) return `returned ${step.result}`;
  return '';
}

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
      ? `This is where they first differ: "${claim}" isn't how a ${manifest.title.toLowerCase()} works.`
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
  const shape = structure(widget.view(step.state));
  shape.classList.toggle('differs', differs);
  const outcome = outcomeText(step);
  box.replaceChildren(shape, el('p', { class: step.error ? 'outcome error' : 'outcome' }, outcome));
}

// ----------------------------------------------------------------- widget

function structure(view) {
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
  const input = el('input', { type: 'number', step: '1', value: '4', 'aria-label': 'Value' });
  const view = el('div');
  const outcome = el('p', { class: 'outcome', 'aria-live': 'polite' });
  const draw = () => view.replaceChildren(structure(widget.view(state)));
  const run = (op) => {
    const needsValue = manifest.ops[op].arg === 'int';
    const arg = needsValue ? Number.parseInt(input.value, 10) : undefined;
    if (needsValue && !Number.isInteger(arg)) {
      outcome.className = 'outcome error';
      outcome.textContent = `${op} needs a whole number`;
      return;
    }
    const step = widget.apply(state, op, arg);
    state = step.state;
    outcome.className = step.error ? 'outcome error' : 'outcome';
    outcome.textContent = [describe({ op, arg }), outcomeText({ ...step, op })].filter(Boolean).join(' → ');
    draw();
    highlightLine(opLines[op] ?? null);
  };
  const buttons = Object.keys(manifest.ops).map((op) => el('button', { type: 'button', onclick: () => run(op) }, op));
  const reset = el('button', { type: 'button', onclick: () => { state = widget.initial(); outcome.textContent = ''; draw(); } }, 'Reset');
  draw();
  return el('div', { class: 'free-play' },
    el('h3', {}, 'Try your own values'),
    el('div', { class: 'controls' }, input, ...buttons, reset),
    view,
    outcome,
  );
}
