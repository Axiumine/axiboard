// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// src/main/app/page-crash.ts: a page whose process crashed loads again (three times in five minutes, then the user
// decides), a page that hangs offers Wait or Reload until it answers, and every page is logged.
const srcPaths = require('../testing/paths');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');

const { watchPages } = require(srcPaths.file('src/main/app/page-crash.ts'));

const soon = () =>
  new Promise((resolve) => {
    setImmediate(resolve);
  });

function setup({ quitting = false, realClock = false } = {}) {
  const app = Object.assign(new EventEmitter(), {
    quits: 0,
    quit() {
      app.quits += 1;
    },
  });
  const state = { quitting, clock: 1_000_000, windows: new Map(), boxes: [], lines: [], answers: [], failBox: false };
  const dialog = {
    showMessageBox: (win, options) =>
      new Promise((resolve, reject) => {
        if (state.failBox) {
          reject(new Error('no display'));
          return;
        }
        const box = {
          win,
          options,
          open: true,
          answer: (response) => {
            box.open = false;
            resolve({ response });
          },
        };
        state.boxes.push(box);
        options.signal?.addEventListener('abort', () => {
          box.open = false;
          resolve({ response: options.cancelId });
        });
      }),
  };
  const log = Object.fromEntries(['info', 'warn', 'error'].map((level) => [level, (...args) => state.lines.push([level, ...args])]));
  watchPages({ app, dialog, log, windowOf: (page) => state.windows.get(page) ?? null, isQuitting: () => state.quitting, ...(realClock ? {} : { now: () => state.clock }) });
  let ids = 0;
  /** A page and the window of it, made as the app would announce it. */
  function page({ type = 'window', url = 'file:///app/out/renderer/index.html?projectWindow=secret&tab=plan', windowless = false } = {}) {
    ids += 1;
    const wc = Object.assign(new EventEmitter(), {
      id: ids,
      reloads: 0,
      crashes: 0,
      destroyed: false,
      dead: false,
      getType: () => type,
      getURL: () => url,
      isDestroyed: () => wc.destroyed,
      isCrashed: () => wc.dead,
      reload() {
        wc.reloads += 1;
      },
      forcefullyCrashRenderer() {
        wc.crashes += 1;
      },
    });
    const win = { destroyed: false, isDestroyed: () => win.destroyed };
    if (!windowless) state.windows.set(wc, win);
    app.emit('web-contents-created', {}, wc);
    return { wc, win };
  }
  const gone = (wc, reason = 'crashed', exitCode = 139) => app.emit('render-process-gone', {}, wc, { reason, exitCode });
  return { app, state, page, gone };
}

const errors = (state) => state.lines.filter(([level]) => level === 'error').map(([, text]) => text);

test('a crashed page is logged with its reason and exit code, without its query, and loads again', () => {
  const { state, page, gone } = setup();
  const { wc } = page();
  gone(wc);
  assert.deepEqual(errors(state), ['[page] window 1 (index.html) is gone: crashed, exit code 139']);
  assert.equal(wc.reloads, 1);
  assert.ok(state.lines.some(([level, text]) => level === 'info' && text === '[page] window 1 (index.html) loads again (1 of 3)'));
});

test('a page with no address yet is named by its kind', () => {
  const { state, page, gone } = setup();
  const { wc } = page({ url: 'not an address' });
  gone(wc);
  assert.equal(errors(state)[0], '[page] window 1 is gone: crashed, exit code 139');
  const noFile = page({ url: 'file:///' }).wc;
  gone(noFile, 'oom', 1);
  assert.equal(errors(state)[1], '[page] window 2 is gone: oom, exit code 1');
});

test('a clean exit, a quit and a page that is no window are logged and not loaded again', () => {
  const { state, page, gone } = setup();
  const { wc } = page();
  gone(wc, 'clean-exit', 0);
  const guest = page({ type: 'webview' }).wc;
  gone(guest, 'killed', 9);
  state.quitting = true;
  gone(wc, 'killed', 9);
  assert.equal(wc.reloads + guest.reloads, 0);
  assert.equal(errors(state).length, 3);
});

test('a window that is gone or has no window is not loaded again', () => {
  const { page, gone } = setup();
  const lone = page({ windowless: true }).wc;
  gone(lone);
  const { wc, win } = page();
  win.destroyed = true;
  gone(wc);
  assert.equal(lone.reloads + wc.reloads, 0);
});

test('a reload that throws is logged', () => {
  const { state, page, gone } = setup();
  const { wc } = page();
  wc.reload = () => {
    throw new Error('gone already');
  };
  gone(wc);
  assert.ok(state.lines.some(([level, text]) => level === 'error' && text === '[page] the reload after a crash failed'));
});

test('three crashes in five minutes load the page again; the fourth asks the user, who may reload or quit', async () => {
  const { app, state, page, gone } = setup();
  const { wc } = page();
  for (let i = 0; i < 3; i += 1) {
    gone(wc);
    state.clock += 60_000;
  }
  assert.equal(wc.reloads, 3);
  gone(wc);
  await soon();
  assert.equal(wc.reloads, 3);
  assert.equal(state.boxes.length, 1);
  const { options } = state.boxes[0];
  assert.deepEqual(options.buttons, ['Reload', 'Quit']);
  assert.equal(options.message, 'This window keeps crashing');
  gone(wc);
  await soon();
  assert.equal(state.boxes.length, 1, 'one question at a time');
  state.boxes[0].answer(0);
  await soon();
  assert.equal(wc.reloads, 4, 'Reload');
  assert.equal(app.quits, 0);
  for (let i = 0; i < 3; i += 1) gone(wc);
  gone(wc);
  await soon();
  state.boxes[1].answer(1);
  await soon();
  assert.equal(app.quits, 1, 'Quit');
  assert.equal(wc.reloads, 7);
});

test('after the user reloaded, or five minutes, the count starts again', async () => {
  const { state, page, gone } = setup();
  const { wc } = page();
  for (let i = 0; i < 3; i += 1) gone(wc);
  state.clock += 5 * 60 * 1000;
  gone(wc);
  await soon();
  assert.equal(wc.reloads, 4);
  assert.equal(state.boxes.length, 0);
});

test('a destroyed page is not loaded again after the question', async () => {
  const { state, page, gone } = setup();
  const { wc } = page();
  for (let i = 0; i < 4; i += 1) gone(wc);
  await soon();
  wc.destroyed = true;
  state.boxes[0].answer(0);
  await soon();
  assert.equal(wc.reloads, 3);
});

test('the question that cannot be shown is logged', async () => {
  const { state, page, gone } = setup();
  const { wc } = page();
  state.failBox = true;
  for (let i = 0; i < 4; i += 1) gone(wc);
  await soon();
  assert.ok(state.lines.some(([, text]) => text === '[page] the question about a window that keeps crashing failed'));
});

test('every other process that goes is logged with its type, name and exit code', () => {
  const { app, state } = setup();
  app.emit('child-process-gone', {}, { type: 'GPU', reason: 'crashed', exitCode: 3 });
  app.emit('child-process-gone', {}, { type: 'Utility', name: 'network', reason: 'oom', exitCode: 9 });
  assert.deepEqual(errors(state), ['[page] the GPU process is gone: crashed, exit code 3', '[page] the Utility process network is gone: oom, exit code 9']);
});

test('a window that stops answering is logged and offers Wait or Reload', async () => {
  const { state, page } = setup();
  const { wc } = page();
  wc.emit('unresponsive');
  await soon();
  assert.ok(state.lines.some(([level, text]) => level === 'warn' && text === '[page] window 1 (index.html) does not respond'));
  assert.equal(state.boxes.length, 1);
  assert.deepEqual(state.boxes[0].options.buttons, ['Wait', 'Reload']);
  wc.emit('unresponsive');
  await soon();
  assert.equal(state.boxes.length, 1, 'one question at a time');
  state.boxes[0].answer(0);
  await soon();
  assert.equal(wc.crashes, 0, 'Wait');
});

test("Reload ends the page's process; the crash that follows loads it again", async () => {
  const { state, page, gone } = setup();
  const { wc } = page();
  wc.emit('unresponsive');
  await soon();
  state.boxes[0].answer(1);
  await soon();
  assert.equal(wc.crashes, 1);
  gone(wc, 'killed', 9);
  assert.equal(wc.reloads, 1);
});

test('the question goes by itself when the page answers again, and does not reload it', async () => {
  const { state, page } = setup();
  const { wc } = page();
  wc.emit('unresponsive');
  await soon();
  wc.emit('responsive');
  await soon();
  assert.equal(state.boxes[0].open, false);
  assert.equal(wc.crashes, 0);
  assert.ok(state.lines.some(([level, text]) => level === 'info' && text === '[page] window 1 (index.html) responds again'));
  wc.emit('responsive');
});

test('a page that dies behind the question takes the box away and loads again, as any crash does', async () => {
  const { state, page, gone } = setup();
  const { wc } = page();
  wc.emit('unresponsive');
  await soon();
  assert.equal(state.boxes[0].open, true);
  gone(wc, 'killed', 9);
  assert.equal(state.boxes[0].open, false, 'the box goes');
  assert.equal(wc.reloads, 1, 'the page loads again');
  await soon();
  assert.equal(wc.crashes, 0, 'nothing is ended a second time');
  wc.emit('unresponsive');
  await soon();
  assert.equal(state.boxes.length, 2, 'the window is free for a new question');
  assert.equal(state.boxes[1].open, true);
});

test('a Reload that is clicked as the page dies is not acted on twice', async () => {
  const { state, page, gone } = setup();
  const { wc } = page();
  wc.emit('unresponsive');
  await soon();
  gone(wc, 'crashed', 139);
  state.boxes[0].answer(1);
  await soon();
  assert.equal(wc.reloads, 1);
  assert.equal(wc.crashes, 0);
});

test('the box that goes with a dead page does not free its window from a question that came after it', async () => {
  const { state, page, gone } = setup();
  const { wc } = page();
  for (let i = 0; i < 3; i += 1) gone(wc);
  wc.emit('unresponsive');
  await soon();
  gone(wc);
  await soon();
  assert.equal(state.boxes.length, 2);
  assert.equal(state.boxes[1].options.message, 'This window keeps crashing');
  gone(wc);
  wc.emit('unresponsive');
  await soon();
  assert.equal(state.boxes.length, 2, 'one question at a time');
});

test('Reload on a page that is dead already loads it', async () => {
  const { state, page } = setup();
  const { wc } = page();
  wc.emit('unresponsive');
  await soon();
  wc.dead = true;
  state.boxes[0].answer(1);
  await soon();
  assert.equal(wc.reloads, 1);
  assert.equal(wc.crashes, 0);
});

test('a page destroyed behind the question is not ended again', async () => {
  const { state, page } = setup();
  const { wc } = page();
  wc.emit('unresponsive');
  await soon();
  wc.destroyed = true;
  state.boxes[0].answer(1);
  await soon();
  assert.equal(wc.crashes, 0);
});

test('a guest page, a page with no window, a window that is gone and a quit are logged, and no question is asked', async () => {
  const { state, page } = setup();
  page({ type: 'webview' }).wc.emit('unresponsive');
  page({ windowless: true }).wc.emit('unresponsive');
  const { wc, win } = page();
  win.destroyed = true;
  wc.emit('unresponsive');
  state.quitting = true;
  page().wc.emit('unresponsive');
  await soon();
  assert.equal(state.boxes.length, 0);
  assert.equal(state.lines.filter(([level]) => level === 'warn').length, 4);
});

test('a question that cannot be shown is logged', async () => {
  const { state, page } = setup();
  state.failBox = true;
  page().wc.emit('unresponsive');
  await soon();
  assert.ok(state.lines.some(([, text]) => text === '[page] the question about a window that does not respond failed'));
});

test('the clock of the computer counts the crashes unless another is given', () => {
  const { page, gone } = setup({ realClock: true });
  const { wc } = page();
  for (let i = 0; i < 3; i += 1) gone(wc);
  assert.equal(wc.reloads, 3);
});
