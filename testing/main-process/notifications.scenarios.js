// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
'use strict';
// main.ts's wiring of the notification centre, the installers, the shortcuts and the untitled files: what it hands
// to each of them, which they call back. Run by test/main-process-notifications.test.js.
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');
const h = require('./boot');

const db = () => require(h.src('db.ts'));
const mainOf = (ctx) => ctx.windows.find((w) => w.loaded.some((f) => String(f).endsWith('index.html')));

/** Boots main with the options a module of main is built with kept, for the one that is made with `new`. */
function capturing(module, name) {
  const made = [];
  const patch = (exports) => ({
    ...exports,
    [name]: class extends exports[name] {
      constructor(...args) { super(...args); made.push(args); }
    },
  });
  return { made, boot: (extra = {}) => h.bootMain({ before: () => db().setSetting('global', {}), ...extra, patches: { [module]: patch, ...(extra.patches || {}) } }) };
}

test('the installers run with the settings, the archive and the news main gives them', async () => {
  const { made, boot } = capturing('installers/runner', 'InstallerRunner');
  const ctx = await boot();
  const [options] = made[0];
  const prompt = require(path.join(h.ROOT, 'src', 'common', 'installers', 'prompt.ts'));
  assert.deepEqual(options.settings(), prompt.settingsFrom(undefined));
  options.hideSession('helper-session');
  assert.equal(db().getMeta('helper-session').archived, 1);
  const win = mainOf(ctx);
  win.webContents.sent.length = 0;
  options.changed();
  const [channel, state] = win.webContents.sent.at(-1);
  assert.equal(channel, 'installers-changed');
  assert.deepEqual(Object.keys(state).sort(), ['changedDefaults', 'clis', 'installers', 'runs', 'settings']);
  assert.deepEqual(state, await ctx.invoke('get-installers'));
});

test('an install that ends tells the session it was asked from, in the notification centre', async () => {
  const { made, boot } = capturing('installers/runner', 'InstallerRunner');
  const ctx = await boot();
  const [options] = made[0];
  options.ended('asker', { url: 'https://example.test/owner/tool' }, { status: 'installed', summary: 'Installed with npm' });
  options.ended('asker', { url: 'https://example.test/owner/other' }, { status: 'failed', summary: 'No network' });
  const page = await ctx.invoke('get-notifications', 'unread');
  assert.deepEqual(page.items.filter((item) => item.sessionId === 'asker').map((item) => [item.sessionId, item.title, item.body]).sort(), [
    ['asker', 'Could not install other', 'No network'],
    ['asker', 'Installed tool', 'Installed with npm'],
  ]);
});

test('a change of the shortcuts reaches every window', async () => {
  const ctx = await h.bootMain({ before: () => db().setSetting('global', {}) });
  const other = new ctx.electron.BrowserWindow({ width: 300, height: 200 });
  for (const win of ctx.windows) win.webContents.sent.length = 0;
  ctx.first('createShortcuts').args[0].emit('shortcuts-changed', { fake: true });
  assert.deepEqual(other.webContents.sent, [['shortcuts-changed', { fake: true }]]);
  assert.deepEqual(mainOf(ctx).webContents.sent, [['shortcuts-changed', { fake: true }]]);
});

test('a new untitled file goes where the main window is, in the projects folder, from a session or a project page only', async () => {
  const { made, boot } = capturing('app/untitled-window', 'UntitledWindows');
  const ctx = await boot();
  const [, options] = made[0];
  assert.equal(options.mainWindow(), mainOf(ctx));
  assert.equal(options.projectsRoot(), require(h.src('projects.ts')).projectsRoot());
  assert.equal(options.isPlace({ id: 'unknown-page' }), false);
});

test('the notification centre finds its window, its sessions\' projects and what an agent tells', async () => {
  const ctx = await h.bootMain({ before: () => db().setSetting('global', {}) });
  const wiring = ctx.first('createAlertCentre').args[0];
  assert.equal(wiring.windows.ofNotifications(), undefined);
  const created = await require(h.src('projects.ts')).createProject({ name: 'Notified project' });
  assert.ok(!created.error, String(created.error));
  assert.equal(wiring.projects.byId(created.id ?? created.project?.id)?.name, 'Notified project');
  assert.equal(wiring.projects.byId('no-such-project') ?? null, null);
  assert.equal(wiring.projects.ofFolder('/folder/of/no/project') ?? null, null);
  const control = ctx.first('createSessionControl').args[0];
  const told = control.notify('agent-session', { kind: 'agent', title: 'Done', body: 'All good' });
  assert.equal(typeof told.id, 'number');
  const page = await ctx.invoke('get-notifications', 'unread');
  assert.deepEqual(page.items.filter((item) => item.sessionId === 'agent-session').map((item) => item.title), ['Done']);
});

test('Send reads the phones and the downloads folder from main, and the list of notifications opens in a window of its own', async () => {
  const ctx = await h.bootMain({ before: () => db().setSetting('global', {}) });
  const options = ctx.first('createNotifications').args[1];
  const { auth, server } = options.remote();
  assert.deepEqual(auth.devices(), []);
  assert.deepEqual(server.status().clients, []);
  assert.equal(options.downloads(), ctx.electron.app.getPath('downloads'));
  const { windows } = ctx.first('createAlertCentre').args[0];
  const before = ctx.windows.length;
  windows.openNotifications();
  assert.equal(ctx.windows.length, before + 1);
  assert.equal(windows.ofNotifications(), ctx.windows.at(-1));
});
