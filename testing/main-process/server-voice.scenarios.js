// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
'use strict';
// What main.ts gives the voice and the screen in Axiboard Server, which has taken its data folder before main.ts is
// loaded. Run by test/main-process-server-voice.test.js, apart from the scenarios of the desktop app: a process is the
// one app or the other.
const test = require('node:test');
const assert = require('node:assert/strict');
const { pathToFileURL } = require('url');
const h = require('./boot');

/** @returns {import('../../src/main/main-types').DbModule} */
const db = () => require(h.src('db.ts'));
/** A row of a screen with no marks. */
const row = (/** @type {string} */ text) => {
  const chars = Array.from(text);
  const plain = chars.map(() => false);
  return { chars, dim: plain, bold: plain, inverse: plain, fg: chars.map(() => null) };
};
/** @returns {typeof import('../../src/main/data-lock')} */
const dataLock = () => require(h.src('data-lock.ts'));
/** @returns {typeof import('../../src/main/local-client')} */
const localClient = () => require(h.src('local-client.ts'));
/** Claude's box, empty. */
const EMPTY = [row('─'.repeat(40)), row('❯ '), row('─'.repeat(40))];

test('on Axiboard Server the voice has a door, types into a session by its screen, and has no page and no screen', async () => {
  /** @type {{ voice: unknown; drawn: unknown[][] }} */
  const given = { voice: null, drawn: [] };
  const ctx = await h.bootMain({
    platform: 'linux',
    before: () => {
      db().setSetting('global', { agentsSeeScreen: true });
      assert.equal(dataLock().holdDataFolder('server'), null);
      const client = localClient();
      client.onComputerVoice((voice) => {
        given.voice = voice;
      });
      client.onScreenRows(async (_replay, cols, rows) => {
        given.drawn.push([cols, rows]);
        return EMPTY;
      });
    },
  });
  const { computer, listening } = ctx.first('createVoice').result;
  assert.equal(given.voice, computer);
  assert.equal(ctx.first('createScreen').result.sees, 'nothing');

  const main = h.need(
    ctx.windows.find((w) => w.loaded.some((file) => file.endsWith('index.html'))),
    'the main window',
  );
  const typed = /** @type {string[]} */ ([]);
  const sessions = ctx.first('init', 'session-cache').args[0].activeSessions;
  sessions.set('live', {
    exited: false,
    runtime: 'claude',
    pty: {
      cols: 90,
      rows: 20,
      write: (/** @type {string} */ data) => {
        typed.push(data);
      },
    },
  });
  assert.deepEqual(await listening.putInSession('live', 'hello'), { ok: true });
  assert.deepEqual([typed, given.drawn], [['hello '], [[90, 20]]]);
  assert.deepEqual(
    main.webContents.sent.filter(([channel]) => channel === 'chat-insert-request' || channel === 'prompt-improver-apply-request'),
    [],
    'no page is asked',
  );

  const page = { sender: main.webContents, senderFrame: { parent: null, url: String(pathToFileURL(h.need(main.loaded[0]))) } };
  await ctx.handler('open-voice-window').fn(page);
  assert.ok(!ctx.windows.some((w) => w.loaded.some((file) => file.endsWith('voice.html'))), 'there is no window of the voice');
  const { values } = h.record(await ctx.invoke('get-global-settings'));
  assert.ok(!('agentsSeeScreen' in h.record(values)));
});
