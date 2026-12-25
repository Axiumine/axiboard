// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What a step that uses the mouse and the keyboard has of the screen: pictures
// of one app that nobody else gets (src/main/screen/looks.ts), and the one stop
// that ends all of it (src/main/app/screen-wiring.ts).
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');
const { fakeMacProgram } = require('../testing/fake-mac-program');
const { FIREFOX, screenApp, settled } = require('../testing/screen-app');
const { lookingWorld, saying } = require('../testing/screen-looks');
const { windowOf } = require('../testing/screen-fakes');
const srcPaths = require('../testing/paths');

const { readKeys } = require(srcPaths.file('src/main/hands/keys'));

const KEYS = 'Control+Shift+Backspace';

test.beforeEach((t) => { t.mock.timers.enable({ apis: ['setTimeout', 'setInterval'] }); });

test('a picture for it is of the app with that whole name, and is not among those of the sessions', async () => {
  const mail = windowOf({ id: '8', app: 'Mailer', title: 'Inbox' });
  const { looks, looker, state } = lookingWorld({ windows: [mail, windowOf({ id: '9', app: 'Mail', program: 'com.apple.mail' })] });
  const shot = await looks.shoot(looker, 'mail');
  assert.deepEqual([shot.window.id, shot.sessionId, shot.place], ['9', 's1', mail.area]);
  assert.deepEqual([shot.part, shot.image], [{ x: 0, y: 0, width: 1600, height: 1200 }, { width: 1270, height: 952 }]);
  assert.deepEqual(state.asked, [{ kind: 'app', app: 'Mail' }]);
  assert.equal(looks.shots.count, 0);
  await assert.rejects(looks.shoot(looker, 'Mai'), saying(/No window of "Mai" is on the screen/));
});

test('who acts on what it sees has that unlocked too, and a session does not', async () => {
  const { looks, looker, look, acts } = lookingWorld();
  await looks.shoot({ ...looker, acts: true }, 'Firefox');
  await look();
  assert.deepEqual(acts, [true, true, false, false]);
});

test('it holds to the same limits, and to a switch of its own', async () => {
  const { looks, looker, state, screen } = lookingWorld({ on: false });
  const own = { ...looker, isOn: () => state.isOwnOn };
  state.isOwnOn = true;
  assert.equal((await looks.shoot(own, 'Firefox')).window.app, 'Firefox');
  await assert.rejects(looks.shoot(looker, 'Firefox'), saying(/turned off/));
  state.yes = () => { state.isOwnOn = false; return Promise.resolve(); };
  await assert.rejects(looks.shoot(own, 'Firefox'), saying(/turned off/), 'also when it is turned off while the user is asked');
  Object.assign(state, { on: true, yes: () => Promise.resolve() });
  await assert.rejects(looks.shoot(own, 'Firefox'), saying(/turned off/), 'the switch of the sessions is not enough');
  state.isOwnOn = true;
  screen.windows = [...screen.windows, windowOf({ id: '3', app: '1Password' })];
  await assert.rejects(looks.shoot(own, 'Firefox'), saying(/password manager/));
});

test('a stop ends it while it is taken, and where the system tells of no windows there is none', async () => {
  const { looks, looker, eyes, screen } = lookingWorld();
  eyes.lookAt = () => { looks.stop(); return Promise.resolve(screen.picture); };
  await assert.rejects(looks.shoot(looker, 'Firefox'), saying(/cancelled/));
  await assert.rejects(lookingWorld({ sees: 'user-picks' }).looks.shoot(looker, 'Firefox'), saying(/does not tell which windows there are/));
});

test('it hears of every stop there is, until it does not listen any more', async () => {
  const mac = fakeMacProgram(({ do: asked }) => (asked === 'windows' ? { windows: [] } : {}));
  const app = screenApp({ platform: 'darwin', macProgram: { name: 'Axiboard Screen', start: mac.start, isDebugged: () => false } });
  let stops = 0;
  const leave = app.screen.onStop(() => { stops += 1; });
  const follow = app.screen.holdKeysWhile(() => true);
  follow();
  app.held.get(KEYS)();
  app.powerMonitor.emit('lock-screen');
  app.powerMonitor.emit('suspend');
  assert.equal(stops, 3);
  await app.call('look_at_screen', {});
  mac.started[0].say({ id: 0, ok: true, event: 'stopped' });
  assert.equal(stops, 4);
  leave();
  app.held.get(KEYS)();
  assert.equal(stops, 4);
});

test('the keys are held, and on Linux the lock is looked for, as long as it says that it needs them', async (t) => {
  const app = screenApp();
  const control = { is: false, stops: 0 };
  app.screen.onStop(() => { control.stops += 1; });
  const follow = app.screen.holdKeysWhile(() => control.is);
  follow();
  assert.deepEqual([app.held.size, app.state.asks ?? 0], [0, 0]);
  control.is = true;
  follow();
  assert.equal(app.held.size, 1);
  assert.equal(app.screen.stopKeys(), 'Ctrl+Shift+Backspace');
  app.state.hint = 'yes';
  t.mock.timers.tick(5000);
  await settled();
  assert.equal(control.stops, 1);
  control.is = false;
  follow();
  assert.equal(app.held.size, 0);
  app.state.asks = 0;
  t.mock.timers.tick(20_000);
  await settled();
  assert.equal(app.state.asks, 0);
});

test('a mark that is there with nobody\'s yes has the keys and the lock looked for too, until it goes', async (t) => {
  const app = screenApp();
  const { looks, holdKeysWhile, sees } = app.screen;
  assert.equal(sees, 'windows');
  holdKeysWhile(() => false)();
  const looker = { id: 'voice:where', name: 'Voice', isOn: () => true, allow: async () => {}, mayStill: () => true, takeBack: () => {} };
  const shot = await looks.shoot(looker, app.state.windowName ?? 'Firefox');
  assert.equal(app.held.size, 0);
  const at = { x: shot.window.area.x + 100, y: shot.window.area.y + 100 };
  await looks.drawOn(looker, { shot, marks: [{ kind: 'pointer', at, text: null }], bare: [at] });
  assert.equal(app.held.size, 1);
  app.state.hint = 'yes';
  t.mock.timers.tick(5000);
  await settled();
  assert.equal(app.held.size, 0);
});

test('while the mouse is used nothing is drawn, and what a session drew before goes as it begins', async () => {
  const app = screenApp();
  const { looks, holdKeysWhile } = app.screen;
  const control = { is: false };
  const follow = holdKeysWhile(() => control.is, { acts: true });
  const looker = { id: 'voice:where', name: 'Voice', isOn: () => true, allow: async () => {}, mayStill: () => true, takeBack: () => {} };
  const shot = await looks.shoot(looker, 'Firefox');
  const at = { x: shot.window.area.x + 100, y: shot.window.area.y + 100 };
  const toDraw = { shot, marks: [{ kind: 'pointer', at, text: null }], bare: [at] };
  await looks.drawOn(looker, toDraw);
  assert.equal(app.drawnNow(), 1);
  control.is = true;
  follow();
  assert.equal(app.drawnNow(), 0);
  await assert.rejects(looks.drawOn(looker, toDraw), /using the mouse/);
  control.is = false;
  follow();
  await looks.drawOn(looker, toDraw);
  assert.equal(app.drawnNow(), 1);
});

test('it is told which keys Axiboard itself answers in any program, by what the system holds at that moment', () => {
  for (const [platform, main] of [['darwin', 'Super'], ['win32', 'Control'], ['linux', 'Control']]) {
    const app = screenApp({ platform });
    const isShortcut = said => app.screen.isShortcut(readKeys(said));
    assert.equal(isShortcut('ctrl+shift+z'), false);
    app.held.set(`${main}+Shift+Z`, () => {});
    assert.deepEqual(['ctrl+shift+z', 'cmd+shift+z', 'ctrl+z', 'shift+up'].map(isShortcut), [true, true, false, false], platform);
    app.held.clear();
    app.held.set('F8', () => {});
    assert.equal(isShortcut('ctrl+shift+z'), false, 'the user chose others');
  }
});

test('two that need the keys hold them until neither does', () => {
  const app = screenApp();
  const uses = { hands: true, look: true };
  const follow = app.screen.holdKeysWhile(() => uses.hands);
  app.screen.holdKeysWhile(() => uses.look)();
  uses.hands = false;
  follow();
  assert.equal(app.held.size, 1);
  uses.look = false;
  follow();
  assert.equal(app.held.size, 0);
});

test('either switch that is turned off ends all of it, and no other setting does while one of them is on', () => {
  const app = screenApp();
  let stops = 0;
  app.screen.onStop(() => { stops += 1; });
  const set = (settings) => { app.state.settings = settings; app.tell('global-settings-changed', {}); return stops; };
  assert.equal(set({ agentsSeeScreen: false, axiboardUsesScreen: true }), 1);
  assert.equal(set({ agentsSeeScreen: false, axiboardUsesScreen: true, theme: 'dark' }), 1);
  assert.equal(set({ agentsSeeScreen: true, axiboardUsesScreen: true }), 1);
  assert.equal(set({ agentsSeeScreen: true, axiboardUsesScreen: false }), 2);
  assert.equal(set({ agentsSeeScreen: true, axiboardUsesScreen: false, theme: 'light' }), 2);
});

test('whether a lock can be told of is known, as a control must not last long where it cannot', async () => {
  const app = screenApp();
  assert.equal(await app.screen.canTellLock(), true);
  app.state.hint = '';
  assert.equal(await app.screen.canTellLock(), false);
});

/** A process of the hands that answers nothing. */
function fakeSpawn() {
  const started = [];
  const spawn = (file, args, options) => {
    const stdin = Object.assign(new EventEmitter(), { written: [], write: (text) => { stdin.written.push(JSON.parse(text)); }, end: () => {} });
    const child = Object.assign(new EventEmitter(), { stdin, stdout: Object.assign(new EventEmitter(), { setEncoding: () => {} }), kill: () => {} });
    started.push({ file, args, options, child });
    return child;
  };
  return { spawn, started };
}

test('on X11 the hands are a process of the app, started when they are first needed', () => {
  const { spawn, started } = fakeSpawn();
  const hands = screenApp({ spawn }).screen.hands({ touched: () => {} });
  assert.equal(started.length, 0);
  void hands.begin({ apps: ['Firefox'], seconds: 900 });
  void hands.under({ x: 1, y: 2 });
  const [{ file, args, options, child }] = started;
  assert.equal(file, process.execPath);
  assert.match(args[0], /screen-hands\.[jt]s$/);
  assert.deepEqual(args.slice(1), [String(process.pid)]);
  assert.equal(options.env.ELECTRON_RUN_AS_NODE, '1');
  assert.deepEqual([options.detached, options.windowsHide, options.stdio], [true, true, ['pipe', 'pipe', 'ignore']]);
  assert.deepEqual(child.stdin.written.map(({ do: asked }) => asked), ['begin', 'under']);
});

test('on a Mac they are the program that sees, which tells who else is at the mouse', async () => {
  let touched = 0;
  const mac = fakeMacProgram();
  const app = screenApp({ platform: 'darwin', macProgram: { name: 'Axiboard Screen', start: mac.start, isDebugged: () => false } });
  const hands = app.screen.hands({ touched: () => { touched += 1; } });
  assert.equal(mac.started.length, 0);
  await hands.begin({ apps: ['Firefox'], seconds: 900 });
  mac.started[0].say({ id: 0, ok: true, event: 'touched' });
  assert.deepEqual([mac.asked.map(({ do: asked }) => asked), touched], [['hello', 'begin'], 1]);
  const alone = fakeMacProgram();
  const other = screenApp({ platform: 'darwin', macProgram: { name: 'Axiboard Screen', start: alone.start, isDebugged: () => false } });
  await other.call('look_at_screen', {});
  alone.started[0].say({ id: 0, ok: true, event: 'touched' });
});

test('on a Mac macOS asks for its permission as the user turns it on, and not at a start or for the sessions', async () => {
  const mac = fakeMacProgram();
  const app = screenApp({ platform: 'darwin', macProgram: { name: 'Axiboard Screen', start: mac.start, isDebugged: () => false } });
  const set = async (settings) => { app.state.settings = settings; app.tell('global-settings-changed', {}); await settled(); return mac.asked.map(({ do: asked }) => asked); };
  assert.deepEqual(await set({ agentsSeeScreen: true }), []);
  assert.deepEqual(await set({ agentsSeeScreen: true, axiboardUsesScreen: true }), ['hello', 'ask-to-act']);
  assert.deepEqual(await set({ agentsSeeScreen: true, axiboardUsesScreen: true, theme: 'dark' }), ['hello', 'ask-to-act']);
});

test('on a Mac a version for everyone has none yet: whoever writes that it is on gets nothing, and nobody is asked for anything', async () => {
  const mac = fakeMacProgram(({ do: asked }) => ({ windows: { windows: [{ ...FIREFOX, isPlain: true, isOurs: false }] }, look: { width: 800, height: 600, body: Buffer.alloc(800 * 600 * 4) } })[asked] ?? {});
  const app = screenApp({ platform: 'darwin', execPath: 'Axiboard', macProgram: { name: 'Axiboard Screen', start: mac.start, isDebugged: () => false } });
  assert.equal(app.screen.hands({ touched: () => {} }), null);
  app.state.settings = { agentsSeeScreen: true, axiboardUsesScreen: true };
  app.tell('global-settings-changed', {});
  await settled();
  assert.deepEqual(mac.asked, []);
  // To look is another thing, and it goes on.
  assert.equal(app.screen.sees, 'windows');
  const { ok, error } = await app.call('look_at_screen', {});
  assert.deepEqual([ok, error], [true, undefined]);
  assert.deepEqual(mac.asked.filter(({ do: asked }) => ['ask-to-act', 'unlock-hands'].includes(asked)), []);
});

test('who had it on where a version for everyone has none finds it off, and it does not come back by itself', () => {
  const settings = { agentsSeeScreen: true, axiboardUsesScreen: true };
  const saved = of => screenApp({ settings, ...of }).state.settings;
  assert.deepEqual(saved({ platform: 'freebsd', execPath: 'axiboard' }), { agentsSeeScreen: true, axiboardUsesScreen: false });
  assert.equal(saved({ platform: 'freebsd' }), settings, 'a test package keeps it');
  assert.equal(saved({ execPath: 'axiboard' }), settings, 'and so does Linux');
});

test('on Windows only what a person tries has them, and they are a process of their own as on X11', () => {
  const hands = of => screenApp({ platform: 'win32', ...of }).screen.hands({ touched: () => {} });
  assert.equal(typeof hands({}).begin, 'function');
  assert.equal(hands({ execPath: 'Axiboard.exe' }), null);
});

test('there are none on Wayland, on Windows on Arm, and on a Mac app without that program', () => {
  for (const of of [{ env: { XDG_SESSION_TYPE: 'wayland' } }, { platform: 'win32', arch: 'arm64' }, { platform: 'darwin' }]) {
    assert.equal(screenApp(of).screen.hands({ touched: () => {} }), null);
  }
});
