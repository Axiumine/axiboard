// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
'use strict';
// What main.ts does when the last window closes and when the app quits: the
// question about unsaved text, what is shut down, which sessions are killed and
// which keep running. Run by test/main-process-quit.test.js.
const test = require('node:test');
const assert = require('node:assert/strict');
const h = require('./boot');

/** @typedef {import('./types').Ctx} Ctx */

/** @returns {import('../../src/main/main-types').DbModule} */
const db = () => require(h.src('db.ts'));
const fresh = (/** @type {Record<string, unknown>} */ stubs = {}, /** @type {import('./types').BootOptions} */ more = {}) =>
  h.bootMain({
    stubs,
    ...more,
    before: (ctx) => {
      db().setSetting('global', {});
      more.before?.(ctx);
    },
  });
const mainOf = (/** @type {Ctx} */ ctx) =>
  h.need(
    ctx.windows.find((w) => w.loaded.some((f) => String(f).endsWith('index.html'))),
    'the main window',
  );
/** @returns {Map<string, import('./types').FakeSession>} */
const sessionsOf = (/** @type {Ctx} */ ctx) => ctx.first('init', 'session-cache').args[0].activeSessions;
const quit = (/** @type {Ctx} */ ctx) => {
  const event = {
    prevented: false,
    preventDefault() {
      event.prevented = true;
    },
  };
  ctx.electron.app.emit('before-quit', event);
  return event;
};
/** @returns {value is { keep(sessionId: string): boolean }} @param {unknown} value */
const isKeeper = (value) => h.isRecord(value) && typeof value.keep === 'function';
/** The buttons of the last dialog asked for. */
const buttons = (/** @type {Ctx} */ ctx) => h.list(h.record(h.last(ctx.dialog.calls)[2]).buttons);

test('the app quits with its last window, except on macOS', async () => {
  const ctx = await fresh();
  await ctx.platformAs('linux', () => ctx.electron.app.emit('window-all-closed'));
  assert.equal(ctx.app.quits, 1);
  await ctx.platformAs('darwin', () => ctx.electron.app.emit('window-all-closed'));
  assert.equal(ctx.app.quits, 1);
});

test('a quit with unsaved text that could not be kept asks first, and Keep Open stops it', async () => {
  const ctx = await fresh();
  ctx.first('createDraftStore').result.failed = () => ['draft-1'];
  ctx.dialog.answer = 0;
  const kept = quit(ctx);
  assert.equal(kept.prevented, true);
  assert.equal(buttons(ctx)[0], 'Keep Open');
  assert.equal(ctx.fakes.control.stops, 0);
  ctx.dialog.answer = 1;
  const asked = ctx.dialog.calls.length;
  const left = quit(ctx);
  assert.equal(left.prevented, false);
  assert.equal(ctx.dialog.calls.length, asked + 1);
  assert.equal(ctx.fakes.control.stops, 1);
  quit(ctx);
  assert.equal(ctx.dialog.calls.length, asked + 1);
  ctx.dialog.answer = 0;
});

test('a quit shuts down what runs: the servers, the watchers, the tasks and the sessions it started', async () => {
  const ctx = await fresh(
    {},
    {
      before: (c) => {
        c.fakes.hc.found = { path: '/opt/hc', version: '1.2.3', source: 'path' };
      },
    },
  );
  await ctx.flush();
  const win = mainOf(ctx);
  const sessions = sessionsOf(ctx);
  /** @type {string[]} */
  const killed = [];
  const tools = (/** @type {string} */ hash) => ({ launchId: null, tokenHash: hash });
  /** @type {string[]} */
  const cleared = [];
  ctx.stubs['db.clearControlTokenHash'] = (/** @type {string} */ hash) => {
    cleared.push(hash);
  };
  sessions.set('stopped-at-close', { exited: false, tools: tools('h-closed'), opencode: true, pty: { kill: () => killed.push('closed') } });
  win.emit('closed');
  assert.deepEqual(killed, ['closed']);
  sessions.set('running', { exited: false, tools: tools('h-running'), pty: { kill: () => killed.push('running') } });
  sessions.set('exited', { exited: true, tools: tools('h-exited'), pty: { kill: () => killed.push('exited') } });
  sessions.set('in-hc', { exited: false, realSessionId: 'in-hc-real', tools: tools('h-hc'), pty: { detach: true, kill: () => killed.push('hc') } });
  sessions.set('broken', {
    exited: false,
    tools: tools('h-broken'),
    pty: {
      kill() {
        throw new Error('gone');
      },
    },
  });
  ctx.fakes.hc.engine.close = () => {
    throw new Error('already closed');
  };
  /** @type {typeof import('../../src/main/usage-source')} */
  const { usageSource } = require(h.src('usage-source.ts'));
  usageSource().onKill(() => killed.push('usage'));
  const event = quit(ctx);
  assert.equal(event.prevented, false);
  assert.deepEqual(killed, ['closed', 'usage', 'running']);
  assert.throws(() => usageSource());
  assert.deepEqual(cleared.sort(), ['h-broken', 'h-closed', 'h-running']);
  assert.equal(ctx.fakes.control.stops, 1);
  assert.equal(ctx.fakes.cbm.stopped, 1);
  assert.equal(ctx.fakes.remote.stops, 1);
  assert.ok(ctx.fakes.opencode.calls.some(([name]) => name === 'close'));
  assert.equal(ctx.fakes.opencode.calls.filter(([name]) => name === 'exited').length, 1);
  const shutdown = h.need(ctx.fakes.bridge.calls.find(([name]) => name === 'shutdownAll'))[1];
  if (!isKeeper(shutdown)) throw new Error('the bridge was not told what to keep');
  assert.equal(shutdown.keep('in-hc'), true);
  assert.equal(shutdown.keep('in-hc-real'), true);
  assert.equal(shutdown.keep('running'), false);
  assert.equal(shutdown.keep('exited'), false);
  assert.equal(shutdown.keep('unknown'), false);
  const inHc = h.need(sessions.get('in-hc'));
  inHc.exited = true;
  assert.equal(shutdown.keep('in-hc'), false);
  inHc.exited = false;
  inHc.pty = null;
  assert.equal(shutdown.keep('in-hc'), false);
});

test('herdr-core is closed with the app, and the language servers and the database go at the very end', async () => {
  /** @type {string[]} */
  const closed = [];
  const ctx = await fresh(
    {
      'db.closeDb': () => {
        closed.push('db');
      },
    },
    {
      before: (c) => {
        c.fakes.hc.found = { path: '/opt/hc', version: '1.2.3', source: 'path' };
      },
    },
  );
  await ctx.flush();
  quit(ctx);
  assert.equal(ctx.fakes.hc.closed, 1);
  const manager = ctx.first('createLspManager').result;
  manager.killAll = () => closed.push('lsp');
  ctx.electron.app.emit('will-quit');
  assert.deepEqual(closed, ['lsp', 'db']);
});

test('a step of the quit that fails is logged, and the sessions are still stopped and herdr-core closed', async () => {
  /** @type {string[]} */
  const cleared = [];
  const ctx = await fresh(
    {
      'db.clearControlTokenHash': (/** @type {string} */ hash) => {
        cleared.push(hash);
      },
    },
    {
      before: (c) => {
        c.fakes.hc.found = { path: '/opt/hc', version: '1.2.3', source: 'path' };
        c.fakes.cbm.client.stop = () => {
          throw new Error('cbm gone');
        };
        const make = c.fakes.remote.make;
        c.fakes.remote.make = (options) => ({
          ...make(options),
          stop: async () => {
            throw new Error('port gone');
          },
        });
      },
    },
  );
  await ctx.flush();
  /** @type {string[]} */
  const killed = [];
  const sessions = sessionsOf(ctx);
  sessions.set('running', { exited: false, tools: { launchId: null, tokenHash: 'h-running' }, pty: { kill: () => killed.push('running') } });
  sessions.set('refusing', { exited: false, tools: { launchId: null, tokenHash: 'h-refusing' }, pty: { kill: () => Promise.reject(new Error('already gone')) } });
  const event = quit(ctx);
  await ctx.flush();
  assert.equal(event.prevented, false);
  assert.deepEqual(killed, ['running']);
  assert.deepEqual(cleared.sort(), ['h-refusing', 'h-running']);
  assert.equal(ctx.fakes.hc.closed, 1);
  const failures = ctx.logCalls
    .filter(([level]) => level === 'error')
    .map(([, text, err]) => [text, h.record(err).message])
    .sort();
  assert.deepEqual(failures, [
    ['[quit] code graph failed', 'cbm gone'],
    ['[quit] phone server failed', 'port gone'],
    ['[quit] stopping refusing failed', 'already gone'],
  ]);
  assert.equal(ctx.fakes.control.stops, 1, 'the steps before and after the failing ones ran');
  sessions.clear();
});

test('a database with much empty room is compacted before it is closed', async () => {
  const { database } = db();
  /** @type {number[]} */
  const sizes = [];
  const bytes = () => Number(h.record(database.prepare('SELECT page_count * page_size AS n FROM pragma_page_count, pragma_page_size').get()).n);
  const ctx = await fresh({
    'db.closeDb': () => {
      sizes.push(bytes());
    },
  });
  database.exec('CREATE TABLE ballast (x)');
  database.prepare('INSERT INTO ballast SELECT zeroblob(1048576) FROM json_each(?)').run(JSON.stringify(Array.from({ length: 60 })));
  database.exec('DROP TABLE ballast');
  assert.ok(bytes() > 60 * 1048576);
  ctx.electron.app.emit('will-quit');
  assert.equal(sizes.length, 1);
  assert.ok(sizes[0] < 10 * 1048576, `${sizes[0]} bytes`);
});

test('a language server that cannot be killed does not keep the database open', async () => {
  /** @type {string[]} */
  const closed = [];
  const ctx = await fresh({
    'db.closeDb': () => {
      closed.push('db');
    },
  });
  ctx.first('createLspManager').result.killAll = () => {
    throw new Error('already gone');
  };
  ctx.electron.app.emit('will-quit');
  assert.deepEqual(closed, ['db']);
  assert.ok(ctx.logCalls.some(([level, text, err]) => level === 'error' && text === '[quit] language servers failed' && h.record(err).message === 'already gone'));
});

test('an update whose quit the user stops at the question about unsaved text can be installed again', async () => {
  const ctx = await fresh({}, { env: { FORCE_UPDATER: '1' } });
  const { updater } = ctx.fakes;
  /** @type {unknown[][]} */
  const installs = [];
  updater.quitAndInstall = (...args) => installs.push(args);
  const phases = () => ctx.fakes.remote.events.filter(([channel]) => channel === 'updater-event').map(([, state]) => h.record(state).phase);
  updater.emit('update-downloaded', { version: '2.0.0' });
  await ctx.invoke('updater-install');
  assert.deepEqual(installs, [[true, true]]);
  assert.equal(phases().at(-1), 'installing');
  ctx.first('createDraftStore').result.failed = () => ['draft-1'];
  ctx.dialog.answer = 0;
  assert.equal(quit(ctx).prevented, true);
  assert.equal(phases().at(-1), 'ready', 'the user kept the app open: the update is not "installing" any more');
  await ctx.invoke('updater-install');
  assert.equal(installs.length, 2);
  ctx.dialog.answer = 0;
});
