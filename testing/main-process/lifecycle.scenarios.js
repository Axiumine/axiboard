// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
'use strict';
// main.ts's life: how it starts on each platform and build, what it does at
// ready, the schedule clock, and what it shuts down at the quit.
// Run by test/main-process-lifecycle.test.js.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const h = require('./boot');

const db = () => require(h.src('db.ts'));
const fresh = (stubs = {}, more = {}) => h.bootMain({ stubs, ...more, before: (ctx) => { db().setSetting('global', {}); db().deleteSetting('remoteAccess'); more.before?.(ctx); } });
const mainOf = (ctx) => ctx.windows.find((w) => w.loaded.some((f) => String(f).endsWith('index.html')));
const sessionsOf = (ctx) => ctx.first('init', 'session-cache').args[0].activeSessions;
// The last one asked for: the schedule clock's first timer, which depends on the second of the minute, may have the same delay as another.
const timer = (ctx, match) => ctx.timers.findLast((t) => (typeof match === 'function' ? match(t) : t.ms === match));

test('a packaged build with an update feed checks for updates and tells the windows what it finds', async () => {
  const ctx = await fresh({}, { packaged: true, before: (c) => { fs.mkdirSync(path.join(c.root, 'resources'), { recursive: true }); fs.writeFileSync(path.join(c.root, 'resources', 'app-update.yml'), 'provider: generic'); } });
  const { updater } = ctx.fakes;
  assert.equal(updater.autoDownload, true);
  assert.equal(updater.autoInstallOnAppQuit, true);
  assert.equal(updater.forceDevUpdateConfig, undefined);
  const events = ctx.fakes.remote.events;
  updater.emit('checking-for-update');
  updater.emit('update-available', { version: '2' });
  updater.emit('update-not-available', { version: '1' });
  updater.emit('download-progress', { percent: 5 });
  updater.emit('update-downloaded', { version: '2' });
  updater.emit('error', new Error('feed down'));
  updater.emit('error', null);
  assert.deepEqual(events.filter(([channel]) => channel === 'updater-event').map(([, type, data]) => [type, data]), [
    ['checking', undefined], ['update-available', { version: '2' }], ['update-not-available', { version: '1' }],
    ['download-progress', { percent: 5 }], ['update-downloaded', { version: '2' }], ['error', { message: 'feed down' }], ['error', { message: 'null' }],
  ]);
  assert.deepEqual(ctx.logCalls.filter(([, tag]) => tag === '[updater] Error:').map(([, , text]) => text), ['feed down', 'null']);
  assert.ok(ctx.logCalls.some(([level, text, data]) => level === 'info' && text === '[updater] update-available' && data.version === '2'));
  assert.ok(ctx.logCalls.some(([level, text, data]) => level === 'info' && text === '[updater] checking' && data === ''));
  timer(ctx, 5000).fn();
  assert.equal(updater.checks, 1);
  const every = timer(ctx, (t) => t.repeat && t.ms === 4 * 60 * 60 * 1000);
  every.fn();
  assert.equal(updater.checks, 2);
  updater.checkError = new Error('offline');
  every.fn();
  timer(ctx, 5000).fn();
  await ctx.flush();
  updater.checkForUpdates = () => Promise.reject(null);
  every.fn();
  timer(ctx, 5000).fn();
  await ctx.flush();
  assert.deepEqual(ctx.logCalls.filter(([, tag]) => tag === '[updater] check failed:').map(([, , text]) => text), ['offline', 'offline', 'null', 'null']);
});

test('a development build skips the updater unless it is forced, and a forced one reads the dev config', async () => {
  const plain = await fresh();
  assert.equal(plain.fakes.updater.autoDownload, undefined);
  assert.equal(plain.fakes.updater.listenerCount('error'), 0);
  const forced = await fresh({}, { env: { FORCE_UPDATER: '1' } });
  assert.equal(forced.fakes.updater.forceDevUpdateConfig, true);
  assert.equal(forced.fakes.updater.listenerCount('error'), 1);
});

test('each platform gets its own start: the Windows app id, and the macOS quit for an update', async () => {
  const win = await fresh({}, { platform: 'win32' });
  assert.equal(win.app.userModelId, 'com.axiumine.axiboard');
  const plain = await fresh();
  assert.equal(plain.app.userModelId, undefined);
  const mac = await fresh({}, { platform: 'darwin' });
  const window = mainOf(mac);
  mac.fakes.remote.running = true;
  const closeEvent = () => { const event = { prevented: false, preventDefault() { event.prevented = true; } }; window.emit('close', event); return event.prevented; };
  assert.equal(closeEvent(), true);
  mac.electron.autoUpdater.emit('before-quit-for-update');
  assert.equal(closeEvent(), false);
});

test('a second copy of the app quits at once, and a copy that starts later is told by the first', async () => {
  const second = await fresh({}, { lock: false });
  assert.equal(second.app.quits, 1);
  assert.equal(second.readyRuns.length, 0);
  assert.equal(second.windows.length, 0);
  const opened = [];
  const ctx = await fresh({ 'app/open-with.createOpenWith': (get) => { opened.get = get; return { open: (files) => opened.push(files), ready: () => opened.push('ready') }; } });
  assert.equal(opened[0], 'ready');
  const win = mainOf(ctx);
  ctx.app.emit('second-instance', {}, ['/app', '/work/note.md', '--flag'], '/cwd');
  assert.deepEqual(opened.at(-1), [path.resolve('/work/note.md')]);
  win.state.visible = false;
  ctx.app.emit('second-instance', {}, ['/app'], '/cwd');
  assert.equal(win.state.visible, true);
  win.emit('closed');
  const count = opened.length;
  ctx.app.emit('second-instance', {}, ['/app'], '/cwd');
  assert.equal(opened.length, count);
  const event = { prevented: false, preventDefault() { event.prevented = true; } };
  ctx.app.emit('open-file', event, '/Users/x/doc.md');
  assert.equal(event.prevented, true);
  assert.deepEqual(opened.at(-1), ['/Users/x/doc.md']);
});

test('the files the app was started with open once the main window is there', async () => {
  const opened = [];
  await fresh({ 'app/open-with.createOpenWith': () => ({ open: (files) => opened.push(files), ready: () => opened.push('ready') }) }, { argv: ['/app', 'a.md', '-x', 'file:///tmp/b.md'] });
  assert.deepEqual(opened, ['ready', [path.resolve('a.md'), '/tmp/b.md']]);
});

test('the dock icon brings the main window back, or makes a new one', async () => {
  const ctx = await fresh();
  const win = mainOf(ctx);
  win.state.visible = false;
  ctx.app.emit('activate');
  assert.equal(win.state.visible, true);
  win.emit('closed');
  const count = ctx.windows.length;
  ctx.app.emit('activate');
  assert.equal(ctx.windows.length, count + 1);
  win.state.destroyed = true;
});

test('what was left for the start runs at ready: remote access, the search index and the graph sweeps', async () => {
  const swept = [];
  const stubs = {
    'db.searchFtsRecreated': true,
    'session-cache.populateCacheViaWorker': () => { swept.push('populate'); },
    'knowledge.sweepOrphans': async () => { swept.push('sweep'); },
    'knowledge.applyConfigDefaults': async () => { throw new Error('no defaults'); },
    'knowledge.reconcileExclusions': async () => { throw new Error('no exclusions'); },
    'knowledge.refreshProjectFolders': () => { swept.push('refresh'); },
    'projects.importLegacySchedules': () => 2,
  };
  const ctx = await fresh(stubs, { before: () => db().setSetting('remoteAccess', { enabled: true, port: 47333 }) });
  assert.deepEqual(swept, ['populate']);
  await ctx.until(() => ctx.fakes.remote.starts.length === 1, 'the remote start');
  assert.deepEqual(ctx.fakes.remote.starts, [47333]);
  assert.ok(ctx.logCalls.some(([level, text]) => level === 'info' && text === '[schedule] Imported 2 schedule file(s) as folder schedules'));
  const sweep = timer(ctx, 30_000);
  assert.equal(sweep.unref, true);
  await sweep.fn();
  await ctx.flush();
  assert.deepEqual(swept, ['populate', 'sweep', 'refresh']);
  assert.ok(ctx.logCalls.some(([, text, why]) => text === '[knowledge] could not apply the CBM defaults' && why === 'no defaults'));
  assert.ok(ctx.logCalls.some(([, text, why]) => text === '[knowledge] exclusions' && why === 'no exclusions'));
  const rejecting = await fresh({ 'knowledge.sweepOrphans': async () => { throw new Error('sweep broke'); } });
  await timer(rejecting, 30_000).fn();
  await rejecting.flush();
  assert.ok(rejecting.logCalls.some(([, text, why]) => text === '[knowledge] sweep failed' && why === 'sweep broke'));
});

test('the legacy schedules that cannot be imported are logged, and nothing imported is not', async () => {
  const none = await fresh({ 'projects.importLegacySchedules': () => 0 });
  assert.ok(!none.logCalls.some(([, text]) => /Imported/.test(text)));
  const broken = await fresh({ 'projects.importLegacySchedules': () => { throw new Error('bad file'); } });
  assert.ok(broken.logCalls.some(([level, text, err]) => level === 'error' && text === '[schedule] legacy import failed' && err.message === 'bad file'));
});

test('the schedule clock fires the due schedules on the minute and the missed ones once at the start', async () => {
  const state = { due: [], missed: [], busy: [] };
  const failWith = (error) => { throw error; };
  const stubs = {
    'projects.dueSchedules': (when, isBusy) => { state.busy.push(isBusy); return state.due; },
    'projects.missedSchedules': (when, isBusy) => { state.busy.push(isBusy); return state.missedError ? failWith(state.missedError) : state.missed; },
    'projects.resolveScheduleLaunch': (id) => (id === 'bad' ? { error: 'folder is gone' } : { schedule: { name: `schedule ${id}` }, id }),
  };
  const ctx = await fresh(stubs);
  const first = ctx.timers[ctx.timers.findLastIndex((t) => t.ms === 20_000) - 1];
  assert.ok(first);
  const events = ctx.fakes.remote.events;
  events.length = 0;
  state.due = ['a', 'bad'];
  await first.fn();
  assert.deepEqual(events.filter(([channel]) => channel === 'schedule-due').map(([, launch]) => launch.id), ['a']);
  assert.ok(ctx.logCalls.some(([level, text]) => level === 'warn' && text === '[schedule] bad: folder is gone'));
  assert.ok(ctx.logCalls.some(([level, text]) => level === 'info' && text === '[schedule] due: schedule a'));
  const minute = timer(ctx, (t) => t.repeat && t.ms === 60_000);
  state.due = [];
  events.length = 0;
  minute.fn();
  assert.deepEqual(events.filter(([channel]) => channel === 'schedule-due'), []);
  state.due = ['b'];
  minute.fn();
  assert.equal(events.filter(([channel]) => channel === 'schedule-due').length, 1);
  const isBusy = state.busy.at(-1);
  sessionsOf(ctx).set('busy-one', { exited: false, _cliBusy: true, pty: {} });
  sessionsOf(ctx).set('idle-one', { exited: false, _cliBusy: false, pty: {} });
  sessionsOf(ctx).set('ended', { exited: true, _cliBusy: true, pty: {} });
  assert.deepEqual(['busy-one', 'idle-one', 'ended', 'unknown'].map(isBusy), [true, false, false, false]);
  state.missed = ['m'];
  const catchUp = timer(ctx, 20_000);
  catchUp.fn();
  assert.ok(ctx.logCalls.some(([, text]) => text === '[schedule] catch-up: schedule m'));
  state.missedError = new Error('db locked');
  catchUp.fn();
  assert.ok(ctx.logCalls.some(([level, text]) => level === 'error' && text === '[schedule] catch-up failed'));
  state.missedError = null;
  state.due = ['z'];
  mainOf(ctx).state.destroyed = true;
  events.length = 0;
  minute.fn();
  assert.deepEqual(events.filter(([channel]) => channel === 'schedule-due'), []);
  ctx.stubs['projects.dueSchedules'] = () => { throw new Error('tick broke'); };
  minute.fn();
  assert.ok(ctx.logCalls.some(([level, text]) => level === 'error' && text === '[schedule] tick failed'));
});
