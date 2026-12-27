// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
'use strict';
// The mouse and the keyboard for a step of the voice's plan, put together with
// the app (src/main/app/screen-control-wiring.ts): the voice is the real one,
// and the windows, the hands and the microphone are made up.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');
const { appPageEvent } = require('../testing/app-page-event');
const srcPaths = require('../testing/paths');
const { step } = require('../testing/reasoning');
const { DONE, next } = require('../testing/screen-control');
const { pictureOf, windowOf } = require('../testing/screen-fakes');
const { createVoiceApp, fakeListening } = require('../testing/voice-app');

const { createScreenControl } = require(srcPaths.file('src/main/app/screen-control-wiring'));

const HEARS = { mode: 'always', isHearing: true, problem: null };
/** The real one: a test has a clock of its own. */
const { setTimeout: later } = globalThis;
const turns = async (count = 40) => { for (let turn = 0; turn < count; turn++) await new Promise((go) => { setImmediate(go); }); };

function using(t, { answers = [next()], settings = {}, platform = 'darwin', hasHands = true, canTellLock = true, keys = '⌃⇧⌫', code = null, holdsCli = false } = {}) {
  t.mock.timers.enable({ apis: ['Date', 'setTimeout', 'setInterval'], now: 1_000_000 });
  let now = 0;
  t.mock.method(performance, 'now', () => now);
  const saved = { axiboardUsesScreen: true, workReasoningProvider: 'claude', ...settings };
  const app = createVoiceApp({
    listening: fakeListening(saved).listening,
    reasoning: {
      tmpDir: require('node:os').tmpdir(),
      run: async ({ onKill }) => {
        world.asked += 1;
        const result = answers.shift() ?? DONE;
        // `holdsCli`: it thinks until it is stopped. An answer given at once can come and be used between two looks of `until`.
        const cancelled = holdsCli && await new Promise((stop) => { onKill?.(() => stop(true)); });
        return { code: 0, stdout: JSON.stringify({ type: 'result', subtype: 'success', result }), stderr: '', timedOut: false, cancelled };
      },
    },
  });
  const world = { asked: 0, did: [], windows: [], heard: [], keysFor: [], stopped: null, hear: null, touched: null, listens: null, isUsed: () => users.some(uses => uses()), isOpen: new Set(), drawn: [], shortcuts: [] };
  const users = [];
  const window = windowOf({ app: 'Numbers' });
  const frameIn = ({ x, y, width, height }, at) => at.x >= x && at.y >= y && at.x < x + width && at.y < y + height;
  const under = (at) => {
    const frame = world.windows.find(({ isGone, bounds }) => !isGone && frameIn(bounds, at));
    return frame ? { id: '41', app: 'Axiboard', title: '', pid: 1 } : { id: window.id, app: window.app, title: '', pid: 2 };
  };
  const hands = {
    begin: async (permit) => { world.did.push(['begin', permit]); }, end() {}, stop() {}, under: async at => under(at), front: async () => under({ x: 200, y: 100 }), raise: async () => {},
    act: async (act) => { world.did.push(['act', act]); return { done: true }; },
  };
  const picture = pictureOf(1600, 1200);
  const part = { x: 0, y: 0, width: 1600, height: 1200 };
  class Win extends EventEmitter {
    webContents = Object.assign(new EventEmitter(), { send: (...args) => { this.told = args; }, setWindowOpenHandler() {} });
    constructor() { super(); world.windows.push(this); }
    static getAllWindows() { return []; }
    loadFile() { return Promise.resolve(); }
    setBounds(bounds) { this.bounds = bounds; }
    isVisible() { return true; }
    getNativeWindowHandle() { return Buffer.alloc(8); }
    getMediaSourceId() { return 'window:41:0'; }
    isDestroyed() { return this.isGone === true; }
    destroy() { this.isGone = true; }
  }
  for (const name of ['setAlwaysOnTop', 'setVisibleOnAllWorkspaces', 'setContentProtection', 'showInactive']) Win.prototype[name] = () => {};
  const handlers = new Map();
  const made = createScreenControl({
    app: new EventEmitter(), BrowserWindow: Win, display: { getCursorScreenPoint: () => ({ x: 0, y: 0 }), getDisplayNearestPoint: () => ({ workArea: { x: 0, y: 0, width: 1600, height: 1000 } }) },
    appPaths: { page: name => name, preload: () => 'preload.js' }, platform, ipcMain: { handle: (channel, handler) => { handlers.set(channel, handler); } },
    voice: { ...app.voice, listening: { onChange: (listener) => { world.listens = state => listener({ state }); return () => {}; }, during: (hear) => { world.hear = said => hear({ startedAt: 0, ...said }); return () => { world.hear = null; }; } } },
    confirmations: () => app.confirmations, currentId: id => `${id} now`, getSettings: () => saved, log: { error: (...args) => { world.did.push(args); } },
    screen: {
      isOpenTo: id => world.isOpen.has(id), canTellLock: async () => canTellLock, stopKeys: () => keys, isShortcut: ({ key }) => world.shortcuts.includes(key),
      hands: ({ touched }) => { world.touched = touched; return hasHands ? hands : null; }, onStop: (listener) => { world.stopped = listener; return () => {}; },
      holdKeysWhile: (isUsed) => { users.push(isUsed); return () => { world.keysFor.push(isUsed()); }; }, sees: 'windows',
      looks: { unlock: async () => {}, findInFront: async () => ({ window, why: null }), firstBare: async () => 0, shoot: async (looker, name, signal) => {
        await looker.allow({ kind: 'app', app: name }, { signal, code });
        return { id: 's', sessionId: looker.id, takenAt: 0, place: window.area, area: window.area, part, image: part, window, wanted: { kind: 'app', app: name }, picture };
      }, drawOn: async (_looker, { marks }) => { world.drawn.push(marks); return () => { world.drawn.push('taken away'); }; } },
    },
  });
  const { plans, control } = app.voice;
  /** Time goes on until it is so. The files of a CLI are real, and a disk that is busy is given real time. */
  const until = async (isSo) => {
    for (let step = 0; step < 2000 && !isSo(); step++) {
      now += 20;
      t.mock.timers.tick(20);
      await turns(5);
      if (step > 100) await new Promise((go) => { later(go, 2); });
    }
    assert.ok(isSo());
  };
  const page = () => ({ ...appPageEvent(), sender: Object.assign(world.windows[0].webContents, { getType: () => 'window' }) });
  /** The user's click in the frame, once it asks and they had the time to read. */
  const doIt = async () => {
    await until(() => made.control.now()?.why === 'sure');
    let steps = 0;
    await until(() => { steps += 1; return steps > 40; });
    handlers.get('ask-screen-control')(page(), 'do-it');
  };
  const start = async (mode = 'do-it') => {
    control.propose({ goal: 'x', steps: [step({ text: 'Write the total', apps: ['Numbers'] })] }, control.startConversation());
    const plan = plans.current();
    plans.inSight(plan, 1, true);
    t.mock.timers.tick(1000);
    plans.inSight(plan, 1, true);
    plans.approve(plan, mode);
    await turns();
  };
  const question = () => app.confirmations.list()[0];
  const yes = async () => { app.confirmations.answer(question().id, true); await turns(); };
  /** The first step, let go on until it thinks. */
  const allowed = async () => { await start(); await yes(); };
  t.after(() => { app.confirmations.closeAll(); plans.stop(); });
  return Object.assign(world, { app, plans, made, saved, handlers, until, page, doIt, start, question, yes, allowed, acts: () => world.did.filter(([what]) => what === 'act').length });
}

test('a step of the plan is done on the screen, after the user\'s yes, with its frame, its keys and the words that stop it', async (t) => {
  const world = using(t);
  await world.start();
  assert.deepEqual([world.question().title, world.keysFor, world.hear], ['Let Axiboard use "Numbers" for 15 minutes?', [true], null], 'the microphone still hears a yes');
  assert.deepEqual(world.question().details.slice(-2).map(({ value }) => value), ['Touch the mouse or the keyboard or press ⌃⇧⌫.', 'Click Stop in the small window that shows what Axiboard does. It ends the whole plan.']);
  assert.match(world.question().details.at(-4).value, /^Before each click/);
  await world.yes();
  assert.notEqual(world.hear, null);
  assert.equal(world.windows[0].told[1].app, 'Numbers');
  await world.doIt();
  await world.until(() => world.plans.current().state === 'done');
  assert.equal(world.acts(), 1);
  assert.deepEqual([world.keysFor, world.hear, world.windows[0].isGone, world.isUsed()], [[true, false], null, true, false]);
  assert.deepEqual(world.app.changes.of('user:voice').filter(({ tool }) => tool === 'screen').map(({ op, targetId }) => [op, targetId]).sort(), [['click', 'Numbers'], ['look', 'Numbers'], ['look', 'Numbers']], 'it looks anew after its question');
});

test('a key that is a shortcut of Axiboard is not pressed, and any other is', async (t) => {
  for (const [shortcuts, times] of [[['down'], 0], [['up'], 1]]) {
    const world = using(t, { answers: [next({ act: 'keys', keys: 'down', target: 'the table' })] });
    world.shortcuts = shortcuts;
    await world.allowed();
    await world.until(() => world.plans.current().state === 'done' || world.made.control.now()?.why === 'sure');
    if (world.made.control.now()?.why === 'sure') {
      await world.doIt();
      await world.until(() => world.plans.current().state === 'done');
    }
    assert.equal(world.acts(), times);
    t.mock.reset();
  }
});

test('the question says "stop" only when somebody listens, and no key that another program has', async (t) => {
  const world = using(t, { keys: null });
  world.listens(HEARS);
  await world.start();
  assert.deepEqual(world.question().details.slice(-2).map(({ value }) => value), ['Touch the mouse or the keyboard or say “pause”.', 'Say “stop”, or click Stop in the small window that shows what Axiboard does. It ends the whole plan.']);
});

test('where nobody can tell that the screen was locked, a yes is a short one', async (t) => {
  const world = using(t, { canTellLock: false });
  await world.start();
  assert.equal(world.question().title, 'Let Axiboard use "Numbers" for 3 minutes?');
});

test('while it goes on a word stops it or pauses it, and none has it go on: a sound of the computer could say that too', async (t) => {
  const world = using(t);
  await world.allowed();
  const say = (text) => { world.hear({ text }); return world.plans.current().state; };
  assert.deepEqual([say('che bel tempo'), say('sì'), say('pausa')], ['approved', 'approved', 'paused']);
  assert.deepEqual([say('riprendi'), say('resume'), say('go on'), say('fallo tu')], ['paused', 'paused', 'paused', 'paused']);
  assert.equal(say('stop'), 'stopped');
  await turns();
  assert.deepEqual([world.hear, world.acts()], [null, 0]);
});

test('so do the keys, the lock and the user at the mouse, and "never mind" is a stop', async (t) => {
  const world = using(t, { holdsCli: true });
  await world.allowed();
  world.stopped();
  assert.deepEqual([world.plans.current().state, world.made.control.now().why], ['paused', 'screen']);
  world.plans.resume();
  await world.until(() => world.made.control.now().doing === 'thinking');
  world.touched();
  assert.deepEqual([world.plans.current().state, world.made.control.now().why], ['paused', 'user']);
  world.hear({ text: 'annulla tutto' });
  await turns();
  assert.equal(world.plans.current().state, 'stopped');
  world.touched();
  world.stopped();
});

test('a switch that is turned off ends the step, and turning it on again does not bring it back', async (t) => {
  for (const [turnOff, why] of [
    [(world) => { world.saved.axiboardUsesScreen = false; world.stopped(true); world.saved.axiboardUsesScreen = true; }, /^Using the mouse and the keyboard was turned off in Settings, so this step stopped\.$/],
    [world => world.stopped(true), /^Looking at the screen was turned off in Settings, so this step stopped too\.$/],
  ]) {
    t.mock.timers.reset();
    t.mock.restoreAll();
    const world = using(t);
    const forget = t.mock.method(world.app.voice.model, 'forgetPictures', async () => {});
    await world.allowed();
    forget.mock.resetCalls();
    world.stopped(false);
    world.plans.resume();
    assert.equal(forget.mock.callCount(), 0, 'a pause keeps what was seen');
    turnOff(world);
    await world.until(() => world.made.control.now() === null);
    const [{ state, key }] = world.plans.current().steps;
    assert.deepEqual([state, world.hear, world.acts()], ['failed', null, 0]);
    assert.match(world.app.voice.board.work.noteOf(key), why);
    forget.mock.resetCalls();
    world.stopped(true);
    assert.equal(forget.mock.callCount(), 1, 'also with no step that goes on');
    world.plans.stop();
  }
});

test('a CLI that may no longer be asked gets no other picture: the step that asks it ends', async (t) => {
  const world = using(t, { holdsCli: true });
  await world.allowed();
  await world.until(() => world.made.control.now().doing === 'thinking');
  world.app.voice.board.thinkers.disallow('codex');
  assert.notEqual(world.made.control.now(), null);
  world.app.voice.board.thinkers.disallow('claude');
  await world.until(() => world.made.control.now() === null);
  const { asked } = world;
  let steps = 0;
  await world.until(() => { steps += 1; return steps > 40; });
  const [{ state, key }] = world.plans.current().steps;
  assert.deepEqual([state, world.acts(), world.asked], ['failed', 0, asked]);
  assert.match(world.app.voice.board.work.noteOf(key), /^You no longer allow Claude Code, so it gets no more pictures\./);
});

test('"Show me where" in a plan with "Guide me" looks once and marks the place: the hands are never asked for, nor their switch', async (t) => {
  const world = using(t, { settings: { axiboardUsesScreen: false, agentsSeeScreen: true }, answers: [JSON.stringify({ see: '', target: '', found: true, x: 5, y: 5 })] });
  const board = () => world.app.handlers.get('get-voice-board')(appPageEvent());
  const show = () => { const { id, revision, hash } = board().plan; return world.app.handlers.get('act-on-voice-plan')(appPageEvent(), { act: 'show-where', plan: { id, revision, hash }, stepId: 'step-1', app: 'Numbers', goesTo: 'Claude Code' }); };
  await world.start('guide');
  assert.deepEqual(board().plan.steps[0].where, { apps: ['Numbers'], goesTo: 'Claude Code', whyNot: '', looking: null, waits: '', note: '' });
  assert.equal(await show(), '');
  assert.deepEqual([world.isUsed(), world.keysFor], [true, [true]], 'the keys that end it are held');
  await turns();
  assert.match(world.question().title, /Claude Code/);
  await world.yes();
  await world.until(() => board().plan.steps[0].where.looking === null);
  assert.deepEqual(world.drawn.map(marks => marks.map(({ kind, text }) => [kind, text])), [[['pointer', null], ['step', null]]]);
  assert.match(board().plan.steps[0].where.note, /^It is marked in the window of "Numbers"\./);
  assert.deepEqual([world.did, world.windows, world.isUsed(), world.keysFor], [[], [], false, [true, false]]);
  assert.deepEqual(world.app.changes.of('user:voice').filter(({ tool }) => tool === 'screen').map(({ op, targetId }) => [op, targetId]), [['look', 'Numbers']]);
  await show();
  world.stopped(false);
  assert.match(board().plan.steps[0].where.note, /^It was stopped/);
  await show();
  world.app.voice.board.thinkers.disallow('claude');
  assert.match(board().plan.steps[0].where.note, /^You no longer allow Claude Code/);
  assert.equal(world.acts(), 0);
});

test('the buttons of the frame are its page\'s alone', async (t) => {
  const world = using(t, { answers: [next({ target: 'Elimina tutto' })] });
  await world.allowed();
  const page = world.page();
  const ask = (what, event = page) => { world.handlers.get('ask-screen-control')(event, what); return world.plans.current().state; };
  assert.equal(world.handlers.get('get-screen-control')(page).app, 'Numbers');
  assert.equal(world.handlers.get('get-screen-control')(appPageEvent()), null);
  assert.deepEqual([ask('pause', appPageEvent()), ask('pause'), ask('resume')], ['approved', 'paused', 'approved']);
  await world.until(() => world.made.control.now().why === 'sure');
  assert.equal(ask('do-it'), 'paused', 'a click this soon was on its way to something else');
  let asked = 0;
  await world.until(() => { asked += 1; return asked > 40; });
  assert.equal(ask('do-it'), 'approved');
  assert.equal(ask('stop'), 'stopped');
});

test('the board says before the yes why such a step is the user\'s', async (t) => {
  for (const [options, why] of [
    [{ settings: { axiboardUsesScreen: false } }, /turned off/], [{ settings: { workReasoningProvider: 'codex' } }, /^Codex can read a picture only from a file/],
    [{ settings: { workReasoningProvider: 'local' } }, /^The local model is not reliable enough to use the screen\. Choose Claude Code in Settings › Agents, or choose Guide me and do it yourself\.$/], [{ hasHands: false }, /on this system/],
  ]) {
    t.mock.timers.reset();
    t.mock.restoreAll();
    const world = using(t, options);
    await world.start();
    const { whyNoScreen, steps } = world.app.handlers.get('get-voice-board')(appPageEvent()).plan;
    assert.match(whyNoScreen, why);
    assert.deepEqual([steps[0].isYours, world.windows], [true, []]);
    world.plans.stop();
  }
});

test('no phone writes in a session that looks at the screen, nor in one of the step that uses it', async (t) => {
  const world = using(t);
  world.isOpen.add('looks');
  t.mock.method(world.app.voice.sessions, 'startedFor', () => [{ sessionId: 's1' }]);
  const open = () => ['looks', 's1 now', 's1', 'other'].map(id => world.made.isOpenTo(id));
  assert.deepEqual(open(), [true, false, false, false]);
  await world.start();
  if (world.question()) await world.yes();
  t.mock.method(world.made.control, 'now', () => null);
  assert.deepEqual(open(), world.isUsed() ? [true, true, false, false] : [true, false, false, false]);
  assert.ok(world.isUsed());
});

test('on Windows it asks the system whether the frame is on another desktop', async (t) => {
  const world = using(t, { platform: 'win32' });
  await world.allowed();
  // What answers that is not on this computer: it counts as in sight, as for the sign of the microphone.
  await world.doIt();
  await world.until(() => world.plans.current().state === 'done');
  assert.equal(world.acts(), 1);
});

test('the screen is used without a question when the user lets it, and one of the Mac is still told of before', async (t) => {
  for (const [settings, code, asks] of [[{ voiceMayUseScreen: true }, null, false], [{ voiceMayUseScreen: true }, '1234', true], [{}, null, true]]) {
    const world = using(t, { settings, code });
    await world.start();
    assert.equal(world.question() !== undefined, asks, JSON.stringify([settings, code]));
    if (!asks) {
      await world.until(() => world.plans.current().state === 'done' || world.made.control.now()?.why === 'sure');
      assert.equal(world.made.control.now()?.why, 'sure', 'a click with no name waits for the user');
    }
    world.plans.stop();
    await turns();
    t.mock.reset();
    t.mock.timers.reset();
  }
});

test('with what cannot be undone allowed as well, nothing is asked at all', async (t) => {
  const world = using(t, { settings: { voiceMayUseScreen: true, voiceMayDoLasting: true } });
  await world.start();
  await world.until(() => world.plans.current().state === 'done');
  assert.deepEqual([world.question(), world.acts()], [undefined, 1]);
});
