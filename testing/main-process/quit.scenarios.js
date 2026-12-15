// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
'use strict';
// What main.ts does when the last window closes and when the app quits: the
// question about unsaved text, what is shut down, which sessions are killed and
// which keep running. Run by test/main-process-quit.test.js.
const test = require('node:test');
const assert = require('node:assert/strict');
const h = require('./boot');

const db = () => require(h.src('db.ts'));
const fresh = (stubs = {}, more = {}) => h.bootMain({ stubs, ...more, before: (ctx) => { db().setSetting('global', {}); more.before?.(ctx); } });
const mainOf = (ctx) => ctx.windows.find((w) => w.loaded.some((f) => String(f).endsWith('index.html')));
const sessionsOf = (ctx) => ctx.first('init', 'session-cache').args[0].activeSessions;
const quit = (ctx) => { const event = { prevented: false, preventDefault() { event.prevented = true; } }; ctx.electron.app.emit('before-quit', event); return event; };

test('the app quits with its last window, except on macOS', async () => {
  const ctx = await fresh();
  ctx.electron.app.emit('window-all-closed');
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
  assert.equal(ctx.dialog.calls.at(-1)[2].buttons[0], 'Keep Open');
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
  const ctx = await fresh({}, { before: (c) => { c.fakes.hc.found = { path: '/opt/hc', version: '1.2.3', source: 'path' }; } });
  await ctx.flush();
  const win = mainOf(ctx);
  const sessions = sessionsOf(ctx);
  const killed = [];
  const tools = (hash) => ({ launchId: null, tokenHash: hash });
  const cleared = [];
  ctx.stubs['db.clearControlTokenHash'] = (hash) => { cleared.push(hash); };
  sessions.set('stopped-at-close', { exited: false, tools: tools('h-closed'), opencode: true, pty: { kill: () => killed.push('closed') } });
  win.emit('closed');
  assert.deepEqual(killed, ['closed']);
  sessions.set('running', { exited: false, tools: tools('h-running'), pty: { kill: () => killed.push('running') } });
  sessions.set('exited', { exited: true, tools: tools('h-exited'), pty: { kill: () => killed.push('exited') } });
  sessions.set('in-hc', { exited: false, realSessionId: 'in-hc-real', tools: tools('h-hc'), pty: { detach: true, kill: () => killed.push('hc') } });
  sessions.set('broken', { exited: false, tools: tools('h-broken'), pty: { kill() { throw new Error('gone'); } } });
  ctx.fakes.hc.engine.close = () => { throw new Error('already closed'); };
  const event = quit(ctx);
  assert.equal(event.prevented, false);
  assert.deepEqual(killed, ['closed', 'running']);
  assert.deepEqual(cleared.sort(), ['h-broken', 'h-closed', 'h-running']);
  assert.equal(ctx.fakes.control.stops, 1);
  assert.equal(ctx.fakes.cbm.stopped, 1);
  assert.equal(ctx.fakes.remote.stops, 1);
  assert.ok(ctx.fakes.opencode.calls.some(([name]) => name === 'close'));
  assert.equal(ctx.fakes.opencode.calls.filter(([name]) => name === 'exited').length, 1);
  const shutdown = ctx.fakes.bridge.calls.find(([name]) => name === 'shutdownAll')[1];
  assert.equal(shutdown.keep('in-hc'), true);
  assert.equal(shutdown.keep('in-hc-real'), true);
  assert.equal(shutdown.keep('running'), false);
  assert.equal(shutdown.keep('exited'), false);
  assert.equal(shutdown.keep('unknown'), false);
  sessions.get('in-hc').exited = true;
  assert.equal(shutdown.keep('in-hc'), false);
  sessions.get('in-hc').exited = false;
  sessions.get('in-hc').pty = null;
  assert.equal(shutdown.keep('in-hc'), false);
});

test('herdr-core is closed with the app, and the language servers and the database go at the very end', async () => {
  const closed = [];
  const ctx = await fresh({ 'db.closeDb': () => { closed.push('db'); } }, { before: (c) => { c.fakes.hc.found = { path: '/opt/hc', version: '1.2.3', source: 'path' }; } });
  await ctx.flush();
  quit(ctx);
  assert.equal(ctx.fakes.hc.closed, 1);
  const manager = ctx.first('createLspManager').result;
  manager.killAll = () => closed.push('lsp');
  ctx.electron.app.emit('will-quit');
  assert.deepEqual(closed, ['lsp', 'db']);
});
