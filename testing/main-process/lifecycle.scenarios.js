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

/** @typedef {import('./types').Ctx} Ctx */
/** @typedef {import('./types').TimerEntry} TimerEntry */

/** @returns {import('../../src/main/main-types').DbModule} */
const db = () => require(h.src('db.ts'));
const fresh = (/** @type {Record<string, unknown>} */ stubs = {}, /** @type {import('./types').BootOptions} */ more = {}) =>
  h.bootMain({
    stubs,
    ...more,
    before: (ctx) => {
      db().setSetting('global', {});
      db().deleteSetting('remoteAccess');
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
// The last one asked for: the schedule clock's first timer, which depends on the second of the minute, may have the same delay as another.
const timer = (/** @type {Ctx} */ ctx, /** @type {import('./types').TimerMatch} */ match) => ctx.timers.findLast((t) => (typeof match === 'function' ? match(t) : t.ms === match));
/** The graph sweep's: the factory's engine ticks every 30 s too, and its timer keeps the app alive. */
const sweepTimer = (/** @type {Ctx} */ ctx) => timer(ctx, (t) => t.ms === 30_000 && t.unref);

/** A packaged build with an update feed, at its start; on Linux, so that the computer's own codesign is not asked. */
const released = async (/** @type {Record<string, unknown>} */ stubs = {}, /** @type {import('./types').BootOptions} */ more = {}) => {
  const ctx = await fresh(stubs, {
    packaged: true,
    platform: 'linux',
    before: (c) => {
      fs.mkdirSync(path.join(c.root, 'resources'), { recursive: true });
      fs.writeFileSync(path.join(c.root, 'resources', 'app-update.yml'), 'provider: generic');
    },
    ...more,
  });
  await ctx.flush();
  return ctx;
};
const updaterEvents = (/** @type {Ctx} */ ctx) => ctx.fakes.remote.events.filter(([channel]) => channel === 'updater-event').map(([, state]) => state);

test('a packaged build with an update feed looks for a new version and tells the windows what it finds', async () => {
  const ctx = await released();
  const { updater } = ctx.fakes;
  assert.equal(updater.autoDownload, false);
  assert.equal(updater.autoInstallOnAppQuit, false);
  assert.equal(updater.forceDevUpdateConfig, undefined);
  h.need(timer(ctx, 5000)).fn();
  assert.equal(updater.checks, 1);
  h.need(timer(ctx, (t) => t.repeat && t.ms === 4 * 60 * 60 * 1000)).fn();
  assert.equal(updater.checks, 2);
  updater.emit('checking-for-update');
  updater.emit('update-available', { version: '2.0.0' });
  updater.emit('error', new Error('feed down'));
  assert.deepEqual(updaterEvents(ctx), [
    { mode: 'auto', phase: 'checking' },
    { mode: 'auto', phase: 'available', version: '2.0.0' },
    { mode: 'auto', phase: 'failed', version: '2.0.0', problem: 'feed down' },
  ]);
  assert.ok(ctx.logCalls.some(([level, tag, text]) => level === 'error' && tag === '[updater]' && text === 'feed down'));
  assert.ok(ctx.logCalls.some(([level, tag, phase, version]) => level === 'info' && tag === '[updater]' && phase === 'available' && version === '2.0.0'));
});

test('a restart for an update asks about the sessions that stop with the app, over the main window when there is one', async () => {
  const ctx = await released();
  const { updater } = ctx.fakes;
  /** @type {unknown[][]} */
  const installs = [];
  updater.quitAndInstall = (...args) => installs.push(args);
  const install = () => ctx.invoke('updater-install');
  updater.emit('update-downloaded', { version: '2.0.0' });
  const sessions = sessionsOf(ctx);
  sessions.set('in-hc', { exited: false, pty: { detach: true } });
  sessions.set('exited', { exited: true, pty: {} });
  const inside = { exited: false, pty: {} };
  sessions.set('inside', inside);
  sessions.set('inside-by-its-other-id', inside);
  ctx.dialog.answer = 1;
  await install();
  assert.equal(h.last(ctx.dialog.calls)[1], mainOf(ctx));
  assert.equal(h.record(h.last(ctx.dialog.calls)[2]).message, 'Restart and stop 1 running session?');
  assert.deepEqual(installs, []);
  ctx.dialog.answer = 0;
  mainOf(ctx).state.destroyed = true;
  await install();
  assert.equal(h.record(h.last(ctx.dialog.calls)[1]).message, 'Restart and stop 1 running session?');
  assert.deepEqual(installs, [[true, true]]);
  assert.equal(h.record(h.last(updaterEvents(ctx))).phase, 'installing');
  for (const id of ['in-hc', 'exited', 'inside', 'inside-by-its-other-id']) sessions.delete(id);
});

test('a Mac build without a certificate opens the page of the new version; one with it, and every other system, download it', async () => {
  const manual = await released({ 'app-updates.hasCertificate': async () => false }, { platform: 'darwin' });
  assert.deepEqual(updaterEvents(manual), [{ mode: 'manual', phase: 'idle' }]);
  manual.fakes.updater.emit('update-available', { version: '2.0.0' });
  await manual.invoke('updater-download');
  assert.deepEqual(manual.electron.shell.opened.slice(-1), ['https://github.com/Axiumine/axiboard/releases/tag/v2.0.0']);
  const signed = await released({ 'app-updates.hasCertificate': async () => true }, { platform: 'darwin' });
  assert.deepEqual(updaterEvents(signed), []);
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
  const closeEvent = () => {
    const event = {
      prevented: false,
      preventDefault() {
        event.prevented = true;
      },
    };
    window.emit('close', event);
    return event.prevented;
  };
  assert.equal(closeEvent(), true);
  mac.electron.autoUpdater.emit('before-quit-for-update');
  assert.equal(closeEvent(), false);
});

test('a copy that starts later is told by the first (the lock is taken before main.ts loads: app/entry.ts)', async () => {
  /** @type {unknown[] & { get?: unknown }} */
  const opened = [];
  const ctx = await fresh({
    'app/open-with.createOpenWith': (/** @type {unknown} */ get) => {
      opened.get = get;
      return { open: (/** @type {string[]} */ files) => opened.push(files), ready: () => opened.push('ready') };
    },
  });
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
  const event = {
    prevented: false,
    preventDefault() {
      event.prevented = true;
    },
  };
  ctx.app.emit('open-file', event, '/Users/x/doc.md');
  assert.equal(event.prevented, true);
  assert.deepEqual(opened.at(-1), ['/Users/x/doc.md']);
});

test('the files the app was started with open once the main window is there', async () => {
  /** @type {unknown[]} */
  const opened = [];
  await fresh({ 'app/open-with.createOpenWith': () => ({ open: (/** @type {string[]} */ files) => opened.push(files), ready: () => opened.push('ready') }) }, { argv: ['/app', 'a.md', '-x', 'file:///tmp/b.md'] });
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
  /** @type {string[]} */
  const swept = [];
  const stubs = {
    'db.searchFtsRecreated': true,
    'session-cache.populateCacheViaWorker': () => {
      swept.push('populate');
    },
    'knowledge.sweepOrphans': async () => {
      swept.push('sweep');
    },
    'knowledge.applyConfigDefaults': async () => {
      throw new Error('no defaults');
    },
    'knowledge.reconcileExclusions': async () => {
      throw new Error('no exclusions');
    },
    'knowledge.refreshProjectFolders': () => {
      swept.push('refresh');
    },
    'projects.importLegacySchedules': () => 2,
  };
  const ctx = await fresh(stubs, { before: () => db().setSetting('remoteAccess', { enabled: true, port: 47333 }) });
  assert.deepEqual(swept, ['populate']);
  await ctx.until(() => ctx.fakes.remote.starts.length === 1, 'the remote start');
  assert.deepEqual(ctx.fakes.remote.starts, [47333]);
  assert.ok(ctx.logCalls.some(([level, text]) => level === 'info' && text === '[schedule] Imported 2 schedule file(s) as folder schedules'));
  const sweep = h.need(sweepTimer(ctx));
  assert.equal(sweep.unref, true);
  await sweep.fn();
  await ctx.flush();
  assert.deepEqual(swept, ['populate', 'sweep', 'refresh']);
  assert.ok(ctx.logCalls.some(([, text, why]) => text === '[knowledge] could not apply the CBM defaults' && why === 'no defaults'));
  assert.ok(ctx.logCalls.some(([, text, why]) => text === '[knowledge] exclusions' && why === 'no exclusions'));
  const rejecting = await fresh({
    'knowledge.sweepOrphans': async () => {
      throw new Error('sweep broke');
    },
  });
  await h.need(sweepTimer(rejecting)).fn();
  await rejecting.flush();
  assert.ok(rejecting.logCalls.some(([, text, why]) => text === '[knowledge] sweep failed' && why === 'sweep broke'));
});

test('the legacy schedules that cannot be imported are logged, and nothing imported is not', async () => {
  const none = await fresh({ 'projects.importLegacySchedules': () => 0 });
  assert.ok(!none.logCalls.some(([, text]) => /Imported/.test(String(text))));
  const broken = await fresh({
    'projects.importLegacySchedules': () => {
      throw new Error('bad file');
    },
  });
  assert.ok(broken.logCalls.some(([level, text, err]) => level === 'error' && text === '[schedule] legacy import failed' && h.record(err).message === 'bad file'));
});

test('the schedule clock fires the due schedules on the minute and the missed ones once at the start', async () => {
  /** @type {{ due: string[], missed: string[], busy: ((id: string) => boolean)[], missedError?: Error | null }} */
  const state = { due: [], missed: [], busy: [] };
  const failWith = (/** @type {Error} */ error) => {
    throw error;
  };
  const stubs = {
    'projects.dueSchedules': (/** @type {Date} */ when, /** @type {(id: string) => boolean} */ isBusy) => {
      state.busy.push(isBusy);
      return state.due;
    },
    'projects.missedSchedules': (/** @type {Date} */ when, /** @type {(id: string) => boolean} */ isBusy) => {
      state.busy.push(isBusy);
      return state.missedError ? failWith(state.missedError) : state.missed;
    },
    'projects.resolveScheduleLaunch': (/** @type {string} */ id) => (id === 'bad' ? { error: 'folder is gone' } : { schedule: { name: `schedule ${id}` }, id }),
  };
  const ctx = await fresh(stubs);
  mainOf(ctx).webContents.emit('did-finish-load');
  const first = ctx.timers[ctx.timers.findLastIndex((t) => t.ms === 20_000) - 1];
  assert.ok(first);
  const events = ctx.fakes.remote.events;
  events.length = 0;
  state.due = ['a', 'bad'];
  await first.fn();
  assert.deepEqual(
    events.filter(([channel]) => channel === 'schedule-due').map(([, launch]) => h.record(launch).id),
    ['a'],
  );
  assert.ok(ctx.logCalls.some(([level, text]) => level === 'warn' && text === '[schedule] bad: folder is gone'));
  assert.ok(ctx.logCalls.some(([level, text]) => level === 'info' && text === '[schedule] due: schedule a'));
  const minute = h.need(timer(ctx, (t) => t.repeat && t.ms === 60_000));
  state.due = [];
  events.length = 0;
  minute.fn();
  assert.deepEqual(
    events.filter(([channel]) => channel === 'schedule-due'),
    [],
  );
  state.due = ['b'];
  minute.fn();
  assert.equal(events.filter(([channel]) => channel === 'schedule-due').length, 1);
  const isBusy = h.last(state.busy);
  sessionsOf(ctx).set('busy-one', { exited: false, _cliBusy: true, pty: {} });
  sessionsOf(ctx).set('idle-one', { exited: false, _cliBusy: false, pty: {} });
  sessionsOf(ctx).set('ended', { exited: true, _cliBusy: true, pty: {} });
  assert.deepEqual(['busy-one', 'idle-one', 'ended', 'unknown'].map(isBusy), [true, false, false, false]);
  state.missed = ['m'];
  const catchUp = h.need(timer(ctx, 20_000));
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
  assert.deepEqual(
    events.filter(([channel]) => channel === 'schedule-due'),
    [],
  );
  ctx.stubs['projects.dueSchedules'] = () => {
    throw new Error('tick broke');
  };
  minute.fn();
  assert.ok(ctx.logCalls.some(([level, text]) => level === 'error' && text === '[schedule] tick failed'));
});

test('a launch that comes due while the main window has not loaded waits for it, and goes once', async () => {
  /** @type {{ due: string[] }} */
  const state = { due: [] };
  const stubs = {
    'projects.dueSchedules': () => state.due,
    'projects.resolveScheduleLaunch': (/** @type {string} */ id) => ({ schedule: { name: `schedule ${id}` }, id }),
  };
  const ctx = await fresh(stubs);
  const page = mainOf(ctx).webContents;
  const first = ctx.timers[ctx.timers.findLastIndex((t) => t.ms === 20_000) - 1];
  const launches = () => ctx.fakes.remote.events.filter(([channel]) => channel === 'schedule-due').map(([, launch]) => h.record(launch).id);
  ctx.fakes.remote.events.length = 0;
  state.due = ['a', 'b'];
  await first.fn();
  assert.deepEqual(launches(), []);
  assert.ok(ctx.logCalls.some(([level, text]) => level === 'info' && text === '[schedule] 2 launch(es) wait for the main window to be loaded'));
  const minute = h.need(timer(ctx, (t) => t.repeat && t.ms === 60_000));
  state.due = ['a'];
  minute.fn();
  assert.deepEqual(launches(), [], 'still not loaded');
  page.emit('did-finish-load');
  assert.deepEqual(launches(), ['a', 'b'], 'once each, though a came due twice');
  page.emit('did-start-loading');
  page.emit('did-start-navigation', { isMainFrame: false, isSameDocument: false });
  state.due = ['b2'];
  minute.fn();
  assert.deepEqual(launches(), ['a', 'b', 'b2'], 'a frame of the page that loads is not the page loading again');
  page.emit('did-start-navigation', { isMainFrame: true, isSameDocument: false });
  state.due = ['c'];
  minute.fn();
  assert.deepEqual(launches(), ['a', 'b', 'b2'], 'a page that loads again is not there');
  page.emit('did-finish-load');
  assert.deepEqual(launches(), ['a', 'b', 'b2', 'c']);
  page.emit('render-process-gone');
  state.due = ['d'];
  minute.fn();
  assert.deepEqual(launches(), ['a', 'b', 'b2', 'c'], 'nor is a page whose process is gone');
});

test('a step of the start that fails, or whose promise rejects, is logged, and the others still run', async () => {
  const stubs = {
    'web-page.setupWebPages': () => {
      throw new Error('no session');
    },
    'knowledge.startWatching': async () => {
      throw new Error('no watcher');
    },
  };
  const ctx = await fresh(stubs, { before: () => db().setSetting('remoteAccess', { enabled: true, port: 47333 }) });
  await ctx.until(() => ctx.logCalls.some(([, text]) => text === '[start] code graph failed'), 'the rejection to be logged');
  const failures = ctx.logCalls.filter(([level, text]) => level === 'error' && /^\[start]/.test(String(text))).map(([, text, err]) => [text, h.record(err).message]);
  assert.deepEqual(failures, [
    ['[start] web pages failed', 'no session'],
    ['[start] code graph failed', 'no watcher'],
  ]);
  assert.ok(mainOf(ctx), 'the window was made');
  assert.ok(timer(ctx, 20_000), 'the schedule clock started');
  assert.ok(sweepTimer(ctx), 'the graph sweep was planned');
  assert.deepEqual(ctx.fakes.remote.starts, [47333], 'remote access came up');
});

test('a main window that cannot be made is a start that failed: nothing after it runs', async () => {
  /** @type {Ctx | undefined} */
  let ctx;
  const refuse = (/** @type {Ctx} */ c) => {
    ctx = c;
    Object.assign(c.electron, {
      BrowserWindow: class {
        constructor() {
          throw new Error('no display');
        }
      },
    });
  };
  await assert.rejects(fresh({}, { before: refuse }), /no display/);
  const booted = h.need(ctx);
  assert.ok(!timer(booted, 20_000), 'the schedule clock did not start');
  assert.equal(booted.fakes.remote.starts.length, 0);
});
