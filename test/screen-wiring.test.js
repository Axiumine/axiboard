// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Looking at the screen put together with the app (src/main/app/screen-wiring.ts):
// a session looks and draws, and all of it ends when the user says so.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');
const srcPaths = require('../testing/paths');
const { fakeMacProgram } = require('../testing/fake-mac-program');
const { fakeImage, fakeScreenElectron } = require('../testing/fake-screen-electron');

const { createScreen } = require(srcPaths.file('src/main/app/screen-wiring'));
const { Confirmations } = require(srcPaths.file('src/main/manage/confirmations'));

const FIREFOX = { id: '7', app: 'Firefox', title: 'News', pid: 1, area: { x: 0, y: 0, width: 800, height: 600 } };
const settled = () => new Promise((resolve) => { setImmediate(resolve); });

function world({ platform = 'linux', macProgram } = {}) {
  const state = { settings: { agentsSeeScreen: true }, idle: 'active', hint: 'no', isBoardAsking: false, front: null };
  const [windows, held, sinks, forked] = [[], new Map(), [], []];
  class FakeWindow {
    constructor() { this.isGone = false; windows.push(this); }

    isDestroyed() { return this.isGone; }

    destroy() { this.isGone = true; }

    getMediaSourceId() { return 'window:99:0'; }

    loadFile() { return Promise.resolve(); }
  }
  for (const name of ['setAlwaysOnTop', 'setVisibleOnAllWorkspaces', 'setIgnoreMouseEvents', 'setContentProtection', 'showInactive']) FakeWindow.prototype[name] = () => {};
  const { electron } = fakeScreenElectron({ sources: [{ id: 'window:7:0', thumbnail: fakeImage({ width: 800, height: 600 }) }] });
  const powerMonitor = Object.assign(new EventEmitter(), { getSystemIdleState: () => state.idle });
  const confirmations = new Confirmations({ changed: (open) => { for (const sink of sinks) sink('confirmations-changed', [open]); } });
  const db = { getSetting: () => state.settings, getMeta: () => null, getCachedSessionInfo: () => ({ aiTitle: 'Fix the parser' }) };
  let tools;
  const screen = createScreen({
    isBoardAsking: () => state.isBoardAsking, platform, arch: 'x64', env: { XDG_SESSION_TYPE: 'x11' }, db, log: { error: () => {} }, addSink: sink => sinks.push(sink),
    run: () => { state.asks = (state.asks ?? 0) + 1; return Promise.resolve({ stdout: state.hint }); }, ...(macProgram ? { macProgram } : {}),
    electron: {
      ...electron, powerMonitor, BrowserWindow: Object.assign(FakeWindow, { getAllWindows: () => [], getFocusedWindow: () => state.front }),
      globalShortcut: { register: (keys, pressed) => { held.set(keys, pressed); return true; }, unregister: (keys) => { held.delete(keys); } },
      utilityProcess: { fork: (file, args, options) => {
        const child = Object.assign(new EventEmitter(), { kill: () => true });
        child.postMessage = ({ id }) => { queueMicrotask(() => { child.emit('message', { id, windows: [FIREFOX] }); }); };
        forked.push([file, args, options]);
        // The app has it for a while after the last question; a test does not wait for that.
        return child;
      } },
    },
    sessionTools: {
      host: { app: { confirmations: () => confirmations }, settingsFor: () => ({ agentSessions: true }), liveState: id => ({ sessionId: id, type: 'cli', projectPath: '/work' }) },
      serveScreen: (made) => { tools = made; },
    },
  });
  const named = name => tools.toolsFor({ callerId: 's1' }).find(tool => tool.name === name);
  /** One call of a session; the user says yes to what it asks. `asked` is how many questions there were. */
  const call = async (name, args, id = 's1') => {
    let asked = 0;
    const done = tools.call(id, named(name), args);
    for (let turn = 0; turn < 5; turn += 1) {
      await settled();
      for (const question of confirmations.list()) { asked += 1; confirmations.answer(question.id, true); }
    }
    return { ...await done, asked };
  };
  const tell = (channel, ...args) => { for (const sink of sinks) sink(channel, args); };
  /** A look and a drawing on it, and what is left of them. */
  const draw = async () => {
    const { value } = await call('look_at_screen', {});
    const { shot } = JSON.parse(value.text);
    const { ok } = await call('annotate_screen', { shot, marks: [{ kind: 'pointer', x: 5, y: 5 }] });
    assert.equal(ok, true);
    return shot;
  };
  const drawnNow = () => windows.filter(({ isGone }) => !isGone).length;
  return { state, held, forked, sinks, powerMonitor, call, tell, draw, drawnNow, tools, confirmations, screen };
}

test.beforeEach((t) => { t.mock.timers.enable({ apis: ['setTimeout', 'setInterval'] }); });
const QUESTION = { sessionId: 's9', from: '"Other"', tool: 'run_task', title: 'Run it', details: [] };

test('a session looks after a yes, draws, and looks again without another', async () => {
  const app = world();
  const first = await app.call('look_at_screen', {});
  assert.deepEqual([first.ok, first.asked], [true, 1]);
  assert.equal((await app.call('look_at_screen', {})).asked, 0);
  await app.draw();
  assert.equal(app.drawnNow(), 1);
  assert.match(app.forked[0][0], /window-list/);
  assert.deepEqual(app.forked[0].slice(1), [[], { serviceName: 'Axiboard Windows', stdio: 'ignore' }]);
  assert.equal(app.forked.length, 1);
});

test('off, which it is until the user turns it on, no session is told of it', () => {
  const app = world();
  for (const settings of [null, {}, { agentsSeeScreen: false }, { agentsSeeScreen: 'yes' }]) {
    app.state.settings = settings;
    assert.deepEqual(app.tools.toolsFor({ callerId: 's1' }), []);
  }
});

/** Whether all has ended: nothing drawn, the image gone, and a new question for the next look. */
async function hasEnded(app, shot) {
  assert.equal(app.drawnNow(), 0);
  assert.equal(app.held.size, 0);
  assert.match((await app.call('annotate_screen', { shot, marks: [] })).error, /This image is gone/);
  assert.equal((await app.call('look_at_screen', {})).asked, 1);
}

test('the keys end all of it', async () => {
  const app = world();
  const shot = await app.draw();
  app.held.get('Control+Shift+Backspace')();
  await hasEnded(app, shot);
});

test('so do the lock of the screen and the sleep of the computer', async () => {
  for (const event of ['lock-screen', 'suspend']) {
    const app = world();
    const shot = await app.draw();
    app.powerMonitor.emit(event);
    await hasEnded(app, shot);
  }
});

test('a lock that is only found out at the next look ends it too', async () => {
  const app = world();
  const shot = await app.draw();
  app.state.hint = 'yes';
  assert.match((await app.call('look_at_screen', {})).error, /locked/);
  app.state.hint = 'no';
  await hasEnded(app, shot);
});

test('and so does turning it off, but no other setting', async () => {
  const app = world();
  const shot = await app.draw();
  app.tell('global-settings-changed', {});
  assert.equal(app.drawnNow(), 1);
  app.state.settings = { agentsSeeScreen: false };
  app.tell('global-settings-changed', {});
  app.state.settings = { agentsSeeScreen: true };
  await hasEnded(app, shot);
});

test('a session that ends takes its yes and its images with it, and one that changes its id keeps them', async () => {
  const app = world();
  const shot = await app.draw();
  app.tell('session-detected', 's1', 's2');
  assert.equal((await app.call('annotate_screen', { shot, marks: [] }, 's2')).ok, true);
  assert.equal((await app.call('look_at_screen', {}, 's2')).asked, 0);
  app.tell('process-exited', 's2', 0);
  assert.match((await app.call('annotate_screen', { shot, marks: [] }, 's2')).error, /This image is gone/);
  assert.equal((await app.call('look_at_screen', {}, 's2')).asked, 1);
  app.tell('cli-busy-state', 's2', true);
  assert.equal((await app.call('look_at_screen', {}, 's2')).asked, 0);
});

test('the app knows which session may look now: by the id it has, until its yes ends', async () => {
  const app = world();
  assert.equal(app.screen.isOpenTo('s1'), false);
  const whileAsked = [];
  app.sinks.push((channel, [list]) => { if (channel === 'confirmations-changed' && list.length) whileAsked.push(app.screen.isOpenTo('s1')); });
  await app.draw();
  assert.deepEqual(whileAsked, [true], 'also while its question is open');
  assert.deepEqual([app.screen.isOpenTo('s1'), app.screen.isOpenTo('s2')], [true, false]);
  app.tell('session-forked', 's1', 's2');
  assert.deepEqual([app.screen.isOpenTo('s1'), app.screen.isOpenTo('s2')], [false, true]);
  app.held.get('Control+Shift+Backspace')();
  assert.equal(app.screen.isOpenTo('s2'), false);
});

test('a session that is forked keeps them too', async () => {
  const app = world();
  const shot = await app.draw();
  app.tell('session-forked', 's1', 's2');
  assert.equal((await app.call('annotate_screen', { shot, marks: [] }, 's2')).ok, true);
  assert.equal((await app.call('look_at_screen', {}, 's2')).asked, 0);
});

test('a question that opens, whoever asks it, takes the drawing away at once, and nothing is drawn until it is answered', async (t) => {
  const app = world();
  const shot = await app.draw();
  const { id } = app.confirmations.request(QUESTION);
  assert.equal(app.drawnNow(), 0);
  const marks = [{ kind: 'pointer', x: 5, y: 5 }];
  const drawing = app.tools.call('s1', app.tools.toolsFor({ callerId: 's1' })[1], { shot, marks });
  assert.match((await drawing).error, /question of Axiboard waits/);
  app.confirmations.answer(id, false);
  assert.equal((await app.call('annotate_screen', { shot, marks })).ok, true);
  // The plan on the board waits for a yes too.
  app.state.isBoardAsking = true;
  t.mock.timers.tick(200);
  assert.equal(app.drawnNow(), 0);
  assert.match((await app.call('annotate_screen', { shot, marks })).error, /question of Axiboard waits/);
});

test('a window of Axiboard that gets the keyboard is not under a drawing', async (t) => {
  const app = world();
  const shot = await app.draw();
  app.state.front = { getBounds: () => ({ x: 900, y: 0, width: 200, height: 200 }) };
  t.mock.timers.tick(200);
  assert.equal(app.drawnNow(), 1);
  app.state.front = { getBounds: () => ({ x: 0, y: 0, width: 200, height: 200 }) };
  t.mock.timers.tick(200);
  assert.equal(app.drawnNow(), 0);
  assert.match((await app.call('annotate_screen', { shot, marks: [{ kind: 'pointer', x: 5, y: 5 }] })).error, /over a window of Axiboard/);
});

test('turned off while the user is asked, the question goes and their yes is not kept', async () => {
  const app = world();
  const looking = app.tools.call('s1', app.tools.toolsFor({ callerId: 's1' })[0], {});
  for (let turn = 0; turn < 20 && !app.confirmations.list().length; turn += 1) await settled();
  app.state.settings = { agentsSeeScreen: false };
  app.tell('global-settings-changed', {});
  assert.deepEqual(app.confirmations.list(), []);
  assert.match((await looking).error, /cancelled/);
  app.state.settings = { agentsSeeScreen: true };
  assert.equal((await app.call('look_at_screen', {})).asked, 1);
});

/** A look whose question is open, and stays open. */
async function asked(app) {
  const looking = app.tools.call('s1', app.tools.toolsFor({ callerId: 's1' })[0], {});
  for (let turn = 0; turn < 20 && !app.confirmations.list().length; turn += 1) await settled();
  assert.equal(app.confirmations.list().length, 1);
  return { looking };
}

test('the keys end it from the first question on, before there is any yes, and are given back at once', async () => {
  const app = world();
  const { looking } = await asked(app);
  app.held.get('Control+Shift+Backspace')();
  assert.match((await looking).error, /cancelled/);
  assert.deepEqual([app.confirmations.list(), app.held.size], [[], 0]);
});

test('on Linux a lock with that question open ends it too', async (t) => {
  const app = world();
  const { looking } = await asked(app);
  app.state.hint = 'yes';
  t.mock.timers.tick(5000);
  await settled();
  assert.deepEqual(app.confirmations.list(), []);
  assert.match((await looking).error, /cancelled/);
});

test('a no gives the keys back at once, and so does a yes that ends by itself', async (t) => {
  let now = 0;
  t.mock.method(performance, 'now', () => now);
  const app = world();
  const { looking } = await asked(app);
  assert.equal(app.held.size, 1);
  app.confirmations.answer(app.confirmations.list()[0].id, false);
  await looking;
  assert.equal(app.held.size, 0);
  now += 5 * 60 * 1000;
  await app.call('look_at_screen', {});
  assert.equal(app.held.size, 1);
  now += 10 * 60 * 1000;
  t.mock.timers.tick(1000);
  assert.equal(app.held.size, 0);
});

test('when the system can no longer tell of a lock, a yes that was given ends sooner', async (t) => {
  let now = 0;
  t.mock.method(performance, 'now', () => now);
  const app = world();
  await app.call('look_at_screen', {});
  const wait = async (ms) => { now += ms; t.mock.timers.tick(5000); for (let turn = 0; turn < 5; turn += 1) await settled(); };
  await wait(60_000);
  assert.equal(app.screen.isOpenTo('s1'), true);
  app.state.hint = '';
  await wait(5000);
  await wait(3 * 60 * 1000 - 1);
  assert.equal(app.screen.isOpenTo('s1'), true, 'for three minutes more');
  now += 1;
  assert.equal(app.screen.isOpenTo('s1'), false);
});

test('on Linux a lock that nobody tells of ends it within seconds, also with no session asking', async (t) => {
  const app = world();
  const shot = await app.draw();
  app.state.hint = 'yes';
  t.mock.timers.tick(5000);
  await settled();
  assert.equal(app.drawnNow(), 0);
  assert.equal(app.held.size, 0);
  app.state.hint = 'no';
  await hasEnded(app, shot);
});

test('it is asked of the system only while there is a yes', async (t) => {
  const app = world();
  t.mock.timers.tick(20_000);
  await settled();
  assert.equal(app.state.asks ?? 0, 0);
  await app.draw();
  app.held.get('Control+Shift+Backspace')();
  app.state.asks = 0;
  for (let turn = 0; turn < 4; turn += 1) { t.mock.timers.tick(5000); await settled(); }
  assert.equal(app.state.asks, 0);
});

test('where the system could not tell of a lock, a yes is for three minutes', async () => {
  const app = world();
  app.state.hint = '';
  const looking = app.tools.call('s1', app.tools.toolsFor({ callerId: 's1' })[0], {});
  for (let turn = 0; turn < 20 && !app.confirmations.list().length; turn += 1) await settled();
  const [{ id, title }] = app.confirmations.list();
  assert.match(title, /for 3 minutes$/);
  app.confirmations.answer(id, false);
  await looking;
});

test('on a Mac no session is told of it: there are no eyes in the app', () => {
  assert.deepEqual(world({ platform: 'darwin' }).tools.toolsFor({ callerId: 's1' }), []);
});

test('on a Mac the program that sees does it, and the user ending it there ends all of it', async () => {
  const told = { ...FIREFOX, isPlain: true, isOurs: false };
  const mac = fakeMacProgram(({ do: asked }) => ({ 'windows': { windows: [told] }, 'look': { width: 800, height: 600, body: Buffer.alloc(800 * 600 * 4) } })[asked] ?? {});
  const app = world({ platform: 'darwin', macProgram: { name: 'Axiboard Screen', start: mac.start } });
  const shot = await app.draw();
  assert.deepEqual([app.forked, mac.started.length], [[], 1]);
  mac.started[0].say({ id: 0, ok: true, event: 'stopped' });
  assert.equal(mac.asked.at(-1).do, 'stop');
  assert.equal(app.drawnNow(), 0);
  assert.match((await app.call('annotate_screen', { shot, marks: [] })).error, /This image is gone/);
  assert.equal((await app.call('look_at_screen', {})).asked, 1);
});

test('on a Mac the user who cancelled the unlocking twice is left alone until they turn it off and on', async (t) => {
  let now = 0;
  t.mock.method(performance, 'now', () => now);
  const mac = fakeMacProgram(({ do: asked }) => ({ windows: { windows: [{ ...FIREFOX, isPlain: true, isOurs: false }] }, unlock: { why: 'not-unlocked' } })[asked] ?? {});
  const app = world({ platform: 'darwin', macProgram: { name: 'Axiboard Screen', start: mac.start } });
  for (let turn = 0; turn < 2; turn += 1) {
    const { error, asked } = await app.call('look_at_screen', {});
    assert.match(error, /did not unlock it/);
    assert.equal(asked, 1);
    now += 60_000;
  }
  const left = await app.call('look_at_screen', {});
  assert.match(left.error, /twice, so nobody looks at it now/);
  assert.equal(left.asked, 0);
  for (const agentsSeeScreen of [false, true]) {
    app.state.settings = { agentsSeeScreen };
    app.tell('global-settings-changed', {});
  }
  assert.equal((await app.call('look_at_screen', {})).asked, 1);
});

test('on a Mac turning it off ends the program that was unlocked: on again, the user unlocks it again', async () => {
  const mac = fakeMacProgram(({ do: asked }) => ({ 'windows': { windows: [{ ...FIREFOX, isPlain: true, isOurs: false }] }, 'look': { width: 800, height: 600, body: Buffer.alloc(800 * 600 * 4) } })[asked] ?? {});
  const app = world({ platform: 'darwin', macProgram: { name: 'Axiboard Screen', start: mac.start } });
  const unlocks = () => mac.asked.filter(command => command.do === 'unlock').length;
  await app.call('look_at_screen', {});
  app.held.get('Control+Shift+Backspace')();
  await app.call('look_at_screen', {});
  assert.deepEqual([unlocks(), mac.started[0].isKilled], [1, false], 'a stop alone does not');
  for (const agentsSeeScreen of [false, true]) {
    app.state.settings = { agentsSeeScreen };
    app.tell('global-settings-changed', {});
  }
  assert.equal(mac.started[0].isKilled, true);
  assert.equal((await app.call('look_at_screen', {})).ok, true);
  assert.equal(unlocks(), 2);
});

test('a session that changes its id while the Mac asks leaves no yes behind when the user cancels', async () => {
  let app = null;
  const mac = fakeMacProgram(({ do: asked }) => {
    if (asked === 'unlock') app.tell('session-forked', 's1', 's2');
    return ({ windows: { windows: [{ ...FIREFOX, isPlain: true, isOurs: false }] }, unlock: { why: 'not-unlocked' } })[asked] ?? {};
  });
  app = world({ platform: 'darwin', macProgram: { name: 'Axiboard Screen', start: mac.start } });
  assert.match((await app.call('look_at_screen', {})).error, /did not unlock it/);
  assert.deepEqual([app.screen.isOpenTo('s1'), app.screen.isOpenTo('s2')], [false, false]);
});

test('a Mac app without that program has no such tools', () => {
  assert.deepEqual(world({ platform: 'darwin' }).tools.toolsFor({ callerId: 's1' }), []);
});
