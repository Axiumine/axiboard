// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
'use strict';
// What main.ts gives the voice, the screen and the check of the installation,
// reached the way the app reaches it: by what a paired phone or a page asks,
// and by what the user says. Run by test/main-process-voice.test.js.
const test = require('node:test');
const assert = require('node:assert/strict');
const { pathToFileURL } = require('url');
const h = require('./boot');

/** @typedef {import('./types').Ctx} Ctx */

/** @returns {import('../../src/main/main-types').DbModule} */
const db = () => require(h.src('db.ts'));
/** The app on Linux with X11, where it has the mouse and the keyboard. */
const start = (/** @type {Record<string, unknown>} */ settings = {}) =>
  h.bootMain({
    platform: 'linux',
    env: { DISPLAY: ':0', XDG_SESSION_TYPE: 'x11' },
    before: () => db().setSetting('global', settings),
  });
/** @returns {Map<string, import('./types').FakeSession>} */
const sessionsOf = (/** @type {Ctx} */ ctx) => ctx.first('init', 'session-cache').args[0].activeSessions;
const mainOf = (/** @type {Ctx} */ ctx) =>
  h.need(
    ctx.windows.find((w) => w.loaded.some((file) => file.endsWith('index.html'))),
    'the main window',
  );
const voiceOf = (/** @type {Ctx} */ ctx) => ctx.first('createVoice').result;
const byPhone = (/** @type {Ctx} */ ctx, /** @type {string} */ method, /** @type {unknown[]} */ ...args) => ctx.first('createRemoteApi').result.call(method, args, { id: 'phone-1', device: { id: 'phone-1', name: 'Phone' } });
/** What a window was sent on a channel, the last time. */
const lastSent = (/** @type {import('./types').FakeWindow} */ win, /** @type {string} */ channel) => h.need(win.webContents.sent.filter(([name]) => name === channel).at(-1), `a ${channel}`);

test('a command goes to the window the user is in, and to the main one when they are in none', async () => {
  const ctx = await start();
  const main = mainOf(ctx);
  const { commands } = voiceOf(ctx);
  const answer = (/** @type {import('./types').FakeWindow} */ win) => {
    ctx.handler('answer-app-command').fn({ sender: win.webContents }, lastSent(win, 'app-command-asked')[1], true);
  };
  const inMain = commands.run({ kind: 'settings' });
  answer(main);
  assert.deepEqual(await inMain, { outcome: 'done' });
  // A session in a window of its own.
  ctx.invoke('open-session-window', 'other');
  const own = h.last(ctx.windows);
  assert.notEqual(own, main);
  ctx.electron.BrowserWindow.focused = own;
  const inOwn = commands.run({ kind: 'command', id: 'commands' });
  answer(own);
  assert.deepEqual(await inOwn, { outcome: 'done' });
});

test('an engine that is deleted in the settings is no longer the chosen one, and nothing else that is saved changes', async () => {
  const ctx = await start();
  const [chosen, other] = ['parakeet-ultra', 'qwen3-asr-1.7b'];
  const main = mainOf(ctx);
  const page = { sender: main.webContents, senderFrame: { parent: null, url: String(pathToFileURL(main.loaded[0])) } };
  const remove = (/** @type {string} */ id) => ctx.handler('delete-speech-engine').fn(page, id);
  const saved = () => h.record(db().getSetting('global'));
  db().setSetting('global', { voiceEngine: chosen, sidebarWidth: 300 });
  assert.deepEqual(await remove(other), { error: null });
  assert.equal(saved().voiceEngine, chosen);
  assert.deepEqual(await remove(chosen), { error: null });
  assert.deepEqual([saved().voiceEngine, saved().sidebarWidth], ['', 300]);
});

test('an engine that is not sure of the language it hears is told the one of the computer', async () => {
  const ctx = await start();
  assert.deepEqual(ctx.first('createVoice').args[0].systemLanguages(), ['it-IT', 'en-US']);
});

test('what is dictated goes to the terminal of its session, when no chat takes it', async () => {
  const ctx = await start();
  const main = mainOf(ctx);
  const { listening } = voiceOf(ctx);
  assert.deepEqual(await listening.putInSession('live', 'hello'), { ok: false, error: 'The session is not running.' });
  sessionsOf(ctx).set('live', { exited: false });
  const put = listening.putInSession('live', 'hello');
  await ctx.invoke('chat-insert-done', h.record(lastSent(main, 'chat-insert-request')[1]).id, false);
  await ctx.flush();
  const asked = h.record(lastSent(main, 'prompt-improver-apply-request')[1]);
  assert.deepEqual([asked.how, asked.sessionId, asked.text], ['dictate', 'live', 'hello']);
  await ctx.invoke('prompt-improver-applied', asked.id, { ok: true });
  assert.deepEqual(await put, { ok: true });
});

test('nothing is marked on the screen while the board asks for a yes', async () => {
  const ctx = await start();
  const { control, plans } = voiceOf(ctx);
  const isBoardAsking = h.need(ctx.first('createScreen').args[0].isBoardAsking);
  assert.equal(isBoardAsking(), false);
  control.propose({ goal: 'A page', steps: [{ text: 'Look', does: ['adds'] }] }, control.startConversation());
  assert.equal(isBoardAsking(), true);
  plans.stop();
  assert.equal(isBoardAsking(), false);
});

test('a step uses the mouse and the keyboard only once the saved settings say so', async () => {
  const ctx = await start();
  const { control } = ctx.first('createScreenControl').result;
  assert.match(control.whyNot(), /^Using the mouse and the keyboard is turned off/);
  db().setSetting('global', { axiboardUsesScreen: true });
  assert.doesNotMatch(control.whyNot(), /turned off/);
});

test('a phone types nothing in a session that may see the screen, by the id it has now', async () => {
  const ctx = await start();
  const screenControl = ctx.first('createScreenControl').result;
  /** @type {string[]} */
  const asked = [];
  screenControl.isOpenTo = (/** @type {string} */ id) => {
    asked.push(id);
    return id === 'now';
  };
  /** @type {unknown[]} */
  const typed = [];
  const pty = {
    write: (/** @type {string} */ data) => {
      typed.push(data);
    },
  };
  sessionsOf(ctx).set('launched', { exited: false, realSessionId: 'now', pty });
  sessionsOf(ctx).set('plain', { exited: false, pty });
  assert.match(String(h.record(await byPhone(ctx, 'terminal-input', 'launched', 'ls')).error), /can only be stopped/);
  assert.deepEqual(typed, []);
  assert.equal(h.record(await byPhone(ctx, 'terminal-input', 'plain', 'ls')).error, undefined);
  assert.deepEqual([asked, typed], [['now', 'plain'], ['ls']]);
});

test('the check of the installation knows whether the terminals outlive the app, and how the phones come in', async () => {
  const check = async (/** @type {Ctx} */ ctx, /** @type {string} */ id) => h.record(await ctx.invoke('check-installation-part', id));
  const inside = await start();
  assert.equal((await check(inside, 'herdr-core')).state, 'fix');
  assert.equal((await check(inside, 'phone-access')).state, 'optional');
  const kept = await h.bootMain({
    platform: 'linux',
    before: (ctx) => {
      db().setSetting('global', {});
      ctx.fakes.hc.found = { path: '/opt/hc/herdr-core', version: '9.9.9', source: 'installed' };
    },
  });
  await kept.until(async () => (await check(kept, 'herdr-core')).state === 'ok', 'the terminals to be in herdr-core');
});
