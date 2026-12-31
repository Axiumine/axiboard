// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The session navigation keys of the grid (grid-view.ts), pinned as test/grid-view-cards-golden.test.js says.
const assert = require('node:assert/strict');
const { makePage, state, scenario, ORDER, show, done } = require('./helpers/grid-view-golden-rig');
const { setInnerHtml } = require('../testing/test-dom.ts');

/** The cards' boxes: a layout of {id: [left, top, width, height]} as getBoundingClientRect answers. */
function layout(env, boxes) {
  for (const [id, [left, top, width, height]] of Object.entries(boxes)) {
    const card = env.document.querySelector(`.grid-card[data-session-id="${id}"]`);
    card.getBoundingClientRect = () => ({ left, top, width, height, right: left + width, bottom: top + height, x: left, y: top });
  }
}

const keyEvent = (env, key, extra = {}) => {
  const prevented = [];
  const e = {
    key,
    code: extra.code || key,
    type: 'keydown',
    metaKey: false,
    ctrlKey: false,
    altKey: false,
    shiftKey: false,
    ...extra,
    preventDefault() {
      prevented.push(true);
    },
  };
  return { e, prevented };
};

scenario('navigateSession and the order of the rows', 'nav-session', async (mode) => {
  const out = {};
  for (const [label, opts] of Object.entries({
    sessions: { tab: 'sessions' },
    projects: { tab: 'projects' },
  })) {
    const env = await makePage(mode, { open: ['a1', 'b1', 'c1', '!c2', 'd1'], sidebar: ['c1', 'a1', 'c2', 'a1', 'x9', 'd1', 'b1'], active: 'a1', ...opts });
    env.eval(`document.body.insertAdjacentHTML('beforeend', '<div id="projects-rows"><div class="session-item" data-session-id="d1"></div><div class="session-item" data-session-id="b1"></div><div class="session-item" data-session-id="a1"></div></div>')`);
    const run = (fn) => env.run(fn);
    const steps = {};
    steps.ids = await run((win) => win.getOrderedOpenSessionIds());
    steps.rows = await run((win) => [...win.sessionNavRows()].map((el) => el.dataset.sessionId));
    await run((win) => win.navigateSession(1));
    steps.next = state(env);
    await run((win) => win.navigateSession(-1));
    steps.prev = state(env);
    await run((win) => win.navigateSession(-1));
    steps.wrap = state(env);
    env.eval('activeSessionId = "not open"');
    await run((win) => win.navigateSession(1));
    steps.unknownCurrent = state(env);
    // The grid: the focused card is the current one, and focusGridCard moves it.
    await show(env);
    state(env);
    env.eval('gridFocusedSessionId = "b1"');
    await run((win) => win.navigateSession(1));
    steps.gridNext = state(env);
    await run((win) => win.navigateSession(-1));
    steps.gridPrev = state(env);
    out[label] = steps;
    assert.deepEqual(done(env), []);
  }
  // Nothing open: nothing happens.
  const empty = await makePage(mode, { open: [], sidebar: ['a1'], active: 'a1' });
  await empty.run((win) => win.navigateSession(1));
  out.empty = state(empty);
  // The page replaces navigateSession (session windows): the keys go through the replacement.
  const patched = await makePage(mode, { open: ['a1', 'b1'], active: 'a1' });
  const seen = [];
  patched.window.navigateSession = (direction) => {
    seen.push(direction);
  };
  const { e } = keyEvent(patched, ']', { code: 'BracketRight', metaKey: true, shiftKey: true });
  out.patched = { handled: await patched.run((win) => win.handleSessionNavKey(e)), seen, state: state(patched) };
  assert.deepEqual(done(empty), []);
  assert.deepEqual(done(patched), []);
  return out;
});

scenario('navigateGrid moves between cards by their position', 'nav-grid', async (mode) => {
  const env = await makePage(mode, { open: ['a1', 'a2', 'b1', 'c1', 'd1', 'd2'], order: ORDER, active: 'a1' });
  const out = {};
  await run0(env, (win) => win.navigateGrid('right'));
  out.notInGrid = state(env);
  await show(env);
  state(env);
  // Two rows of three cards, then a lone one under the first.
  layout(env, { a1: [0, 0, 500, 300], a2: [520, 0, 500, 300], b1: [1040, 0, 500, 300], c1: [0, 320, 500, 300], d1: [520, 320, 500, 300], d2: [0, 700, 500, 300] });
  const steps = [];
  const go = async (dir) => {
    await run0(env, (win) => win.navigateGrid(dir));
    steps.push([dir, state(env).globals.gridFocusedSessionId]);
  };
  env.eval('gridFocusedSessionId = "a1"');
  for (const dir of ['right', 'right', 'right', 'down', 'left', 'left', 'down', 'down', 'up', 'up', 'up', 'left', 'sideways']) await go(dir);
  out.steps = steps;
  // A focus that is no card: the first card takes it.
  env.eval('gridFocusedSessionId = "nobody"; activeSessionId = "nobody2"');
  await run0(env, (win) => win.navigateGrid('down'));
  out.noCurrent = state(env);
  // Closing every card: nothing to do.
  await run0(env, (win) => win.unwrapGridCards());
  env.eval('gridViewActive = true');
  await run0(env, (win) => win.navigateGrid('down'));
  out.noCards = state(env);
  assert.deepEqual(done(env), []);
  return out;
});
async function run0(env, fn) {
  return env.run(fn);
}

const NAV_KEYS = [
  ['Cmd+Shift+[', { key: '{', code: 'BracketLeft', shiftKey: true }],
  ['Cmd+Shift+]', { key: '}', code: 'BracketRight', shiftKey: true }],
  ['Cmd+Left', { key: 'ArrowLeft' }],
  ['Cmd+Right', { key: 'ArrowRight' }],
  ['Cmd+Up', { key: 'ArrowUp' }],
  ['Cmd+Down', { key: 'ArrowDown' }],
  ['Cmd+Shift+Left', { key: 'ArrowLeft', shiftKey: true }],
  ['Cmd+Alt+Left', { key: 'ArrowLeft', altKey: true }],
  ['Cmd+K', { key: 'k' }],
  ['plain Left', { key: 'ArrowLeft', noMod: true }],
  ['Cmd+Shift+[ keyup', { key: '{', code: 'BracketLeft', shiftKey: true, type: 'keyup' }],
  ['Cmd+Left keyup', { key: 'ArrowLeft', type: 'keyup' }],
];

/** The modifier of the session keys: Cmd on a Mac, Ctrl elsewhere. */
const primaryMod = (mac) => (mac ? { metaKey: true } : { ctrlKey: true });

/** What one key of the table is taken for and does; the active session is then b1 again, for the next. */
function pressKey(env, mac, label, init) {
  const { noMod, ...rest } = init;
  const mod = noMod ? {} : primaryMod(mac);
  const { e, prevented } = keyEvent(env, rest.key, { ...rest, ...mod });
  const win = env.window;
  const row = {
    label,
    isSessionNavKey: win.isSessionNavKey(e),
    isLineJumpKey: win.isLineJumpKey(e),
    handled: win.handleSessionNavKey(e),
    prevented: prevented.length,
    log: JSON.parse(env.eval('JSON.stringify(__log.splice(0))')),
    active: env.eval('activeSessionId'),
  };
  env.eval('activeSessionId = "b1"');
  return row;
}

/** In the grid the arrows go to navigateGrid (the page's, looked up when the key comes): the moves it was asked for. */
function gridKeys(env, mac) {
  const moves = [];
  env.window.navigateGrid = (dir) => moves.push(dir);
  env.eval('gridViewActive = true');
  for (const key of ['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown']) {
    const { e } = keyEvent(env, key, primaryMod(mac));
    env.window.handleSessionNavKey(e);
  }
  return moves;
}

scenario('the session navigation keys', 'nav-keys', async (mode) => {
  const out = {};
  for (const mac of [true, false]) {
    const env = await makePage(mode, { open: ['a1', 'b1', 'c1'], active: 'b1', mac });
    out[mac ? 'mac' : 'other'] = NAV_KEYS.map(([label, init]) => pressKey(env, mac, label, init));
    out[mac ? 'macGrid' : 'otherGrid'] = gridKeys(env, mac);
    assert.deepEqual(done(env), []);
  }
  return out;
});

scenario('isTextEditingTarget', 'text-target', async (mode) => {
  const env = await makePage(mode, {});
  const doc = env.document;
  const make = (html) => setInnerHtml(doc.createElement('div'), html).firstChild;
  const editable = make('<div contenteditable="true"></div>');
  Object.defineProperty(editable, 'isContentEditable', { value: true });
  const out = {
    input: env.window.isTextEditingTarget(make('<input>')),
    textarea: env.window.isTextEditingTarget(make('<textarea></textarea>')),
    select: env.window.isTextEditingTarget(make('<select></select>')),
    editable: env.window.isTextEditingTarget(editable),
    div: env.window.isTextEditingTarget(make('<div></div>')),
    button: env.window.isTextEditingTarget(make('<button></button>')),
    nul: env.window.isTextEditingTarget(null),
    undef: env.window.isTextEditingTarget(undefined),
  };
  assert.deepEqual(done(env), []);
  return out;
});
