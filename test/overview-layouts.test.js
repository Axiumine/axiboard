// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The layouts of the Overview on the app's own database (src/main/overview/layouts.ts), and what a page and a phone may ask
// of a project's Overview (src/main/overview/ipc.ts, src/main/remote-overview.ts): a wrong argument is answered in words.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { file, underElectron } = require('../testing/electron-db');
const { fakeIpc, wrappers } = require('../testing/fake-ipc');
const paths = require('../testing/paths');

const { createRemoteApi } = require(paths.file('remote-api'));
const ipcRegistry = require(paths.file('ipc-registry'));
const { registerOverview } = require(paths.file('src/main/overview/ipc'));
const { DEFAULT_LAYOUT } = require(paths.file('shared/src/overview/catalog'));
require(paths.file('src/main/remote-overview'));

const SETUP = `
  const { OverviewLayouts } = require(${file('src/main/overview/layouts')});
  const { DEFAULT_LAYOUT } = require(${file('shared/src/overview/catalog')});
  const warned = [];
  let now = 1000;
  const open = connection => new OverviewLayouts(connection, { now: () => now, warn: line => warned.push(line) });
  const layouts = open(database);
  const [widget, other] = DEFAULT_LAYOUT.items;
  const of = (...items) => ({ version: 1, items: items.map((item, i) => ({ ...item, x: 0, y: i * 20 })) });
  const idsOf = layout => layout.items.map(({ id }) => id);
  const damage = (projectId, text) => database.prepare('INSERT OR REPLACE INTO overview_layouts (projectId, layout, revision, modified) VALUES (?, ?, 5, ?)').run(projectId, text, 'm');
`;

test('the layouts in the database', { concurrency: 2 }, async (t) => {
  await Promise.all([
    t.test('a project shows its own layout, else the common one, else the usual one', () =>
      underElectron(`${SETUP}
      const usual = { layout: DEFAULT_LAYOUT, revision: 0 };
      assert.deepEqual(layouts.get('p1'), { ...usual, own: false, common: usual });
      assert.deepEqual(layouts.save(null, of(widget), 0), { ok: true, revision: 1000 });
      assert.deepEqual([idsOf(layouts.get('p1').layout), layouts.get('p1').revision, layouts.get('p1').own], [[widget.id], 0, false]);
      assert.deepEqual(layouts.save('p1', of(other), 0), { ok: true, revision: 1000 });
      const own = layouts.get('p1');
      assert.deepEqual([idsOf(own.layout), own.revision, own.own, idsOf(own.common.layout), own.common.revision], [[other.id], 1000, true, [widget.id], 1000]);
      assert.equal(layouts.get('p2').own, false);
      layouts.reset('p1');
      assert.equal(layouts.get('p1').own, false);
      layouts.save('p1', of(other), 0);
      layouts.forget('p1');
      assert.equal(database.prepare('SELECT COUNT(*) AS n FROM overview_layouts').get().n, 1);
    `),
    ),
    t.test('a revision only grows, after a reset and with a clock put back too, and an old one saves nothing', () =>
      underElectron(`${SETUP}
      assert.deepEqual(layouts.save('p1', of(widget), 7), { stale: true, layout: DEFAULT_LAYOUT, revision: 0 });
      const first = layouts.save('p1', of(widget), 0).revision;
      now = 10; // the clock was put back
      const second = layouts.save('p1', of(widget, other), first).revision;
      assert.deepEqual([first, second], [1000, 1001]);
      const { layout, ...stale } = layouts.save('p1', of(other), first);
      assert.deepEqual([stale, idsOf(layout)], [{ stale: true, revision: 1001 }, [widget.id, other.id]]);
      layouts.reset('p1');
      now = 2000;
      assert.equal(layouts.save('p1', of(other), 0).revision, 2000);
      assert.equal(layouts.save('p1', of(widget), second).stale, true, 'one remembered from before a reset is never that of a new row');
      assert.equal(layouts.save(null, of(widget), 3).stale, true);
      for (const wrong of [null, {}, { version: 2, items: [] }, { version: 1, items: [{ id: '', x: 0, y: 0, w: 1, h: 1 }] }]) assert.match(layouts.save('p1', wrong, 2000).error, /^The layout was not saved: .+\\.$/);
      assert.deepEqual(idsOf(layouts.get('p1').layout), [other.id]);
    `),
    ),
    t.test('two that write at the same time: one saves, the other is told', () =>
      underElectron(`${SETUP}
      const Sqlite = require('better-sqlite3');
      const second = open(new Sqlite(database.name));
      const read = [layouts.get('p1').revision, second.get('p1').revision];
      const answers = [layouts.save('p1', of(widget), read[0]), second.save('p1', of(other), read[1])];
      assert.deepEqual([answers[0].ok, answers[1].stale, idsOf(answers[1].layout)], [true, true, [widget.id]]);
    `),
    ),
    t.test('a layout that cannot be read stays where it is, is told once, and gives way to the next one saved', () =>
      underElectron(`${SETUP}
      layouts.save(null, of(widget), 0);
      const texts = ['not json', JSON.stringify({ version: 2, items: [] })];
      for (const text of texts) {
        damage('p1', text);
        const { layout, revision, own, unreadable } = layouts.get('p1');
        assert.deepEqual([idsOf(layout), revision, own, unreadable], [[widget.id], 0, false, true]);
      }
      assert.equal(warned.length, 1);
      assert.match(warned[0], /^the layout of project p1 cannot be read and is left out: /);
      assert.equal(database.prepare("SELECT layout FROM overview_layouts WHERE projectId = 'p1'").get().layout, texts[1]);
      assert.equal(layouts.save('p1', of(other), 0).ok, true);
      assert.equal('unreadable' in layouts.get('p1'), false);
      damage('', 'not json');
      assert.deepEqual([layouts.get('p2').layout, layouts.get('p2').common.unreadable], [DEFAULT_LAYOUT, true]);
      assert.match(warned[1], /^the common layout cannot be read/);
      const silent = new OverviewLayouts(database);
      damage('p3', '');
      assert.equal(silent.get('p3').unreadable, true);
      assert.ok(silent.save('p3', of(widget), 0).revision > 1e12, 'by the clock of the computer');
    `),
    ),
  ]);
});

/** The handlers over stand-ins that say what they were asked. */
function register(answers = {}) {
  const calls = [];
  const record =
    (name) =>
    (...args) => {
      calls.push([name, ...args]);
      return typeof answers[name] === 'function' ? answers[name](...args) : answers[name];
    };
  const ipc = fakeIpc();
  registerOverview(ipc.ipcMain, wrappers, {
    layouts: { get: record('get'), save: record('save'), reset: record('reset') },
    isProject: (id) => id === 'p1',
    layoutChanged: record('changed'),
    hub: { read: record('read') },
    visits: { see: record('see') },
    remotes: { choose: record('choose'), list: record('list') },
    isGitFolder: (_id, path) => path === '/work/one',
    remoteChosen: record('chosen'),
    mayQuote: () => answers.mayQuote ?? true,
  });
  return { calls, ipc, ask: (channel, ...args) => ipc.invoke(channel, ...args) };
}

test('a layout is read, saved and reset for a project there is, and every window is told', async () => {
  const saves = [{ ok: true, revision: 5 }, { ok: true, revision: 6 }, { stale: true }];
  const { ask, calls } = register({ get: { own: false }, save: () => saves.shift() });
  const [none, layout] = [{ error: 'There is no such project.' }, { version: 1, items: [] }];
  for (const wrong of ['p2', null, 7, undefined]) for (const channel of ['get-overview-layout', 'reset-overview-layout', 'see-project']) assert.deepEqual(await ask(channel, wrong, true), none);
  assert.deepEqual(await ask('save-overview-layout', 'p2', layout, 0), none);
  for (const wrong of [undefined, '0', 1.5]) assert.deepEqual(await ask('save-overview-layout', 'p1', layout, wrong), { error: 'A layout is saved from the revision it was read with.' });
  assert.deepEqual(calls, []);
  assert.deepEqual(await ask('get-overview-layout', 'p1'), { own: false });
  assert.deepEqual([await ask('save-overview-layout', 'p1', layout, 0), await ask('save-overview-layout', null, layout, 5), await ask('save-overview-layout', 'p1', layout, 1)], [{ ok: true, revision: 5 }, { ok: true, revision: 6 }, { stale: true }]);
  assert.deepEqual(await ask('reset-overview-layout', 'p1'), { ok: true });
  assert.deepEqual(calls, [
    ['get', 'p1'],
    ['save', 'p1', layout, 0],
    ['changed', 'p1'],
    ['save', null, layout, 5],
    ['changed', null],
    ['save', 'p1', layout, 1],
    ['reset', 'p1'],
    ['changed', 'p1'],
  ]);
});

test("a source is asked for by a name that may be one, and comes without the agents' words where they are turned off", async () => {
  const answers = { read: async () => ({ state: 'ready', value: { unread: [{ said: 'Done' }] }, readAt: 1 }) };
  const { ask, calls, ipc } = register(answers);
  for (const wrong of [
    [null, 'plan'],
    ['p1', null],
    ['p1', 'x'.repeat(41)],
  ])
    assert.deepEqual(await ask('read-overview-source', ...wrong), { state: 'error', message: 'There is no such source.' });
  assert.equal((await ask('read-overview-source', 'p1', 'marks')).value.unread[0].said, 'Done');
  await ask('read-overview-source', 'p1', 'x'.repeat(40), { force: true });
  await ask('read-overview-source', 'p1', 'marks', { force: 'yes' });
  assert.deepEqual(
    calls.map(([, , , opts]) => opts.force),
    [false, true, false],
  );
  answers.mayQuote = false;
  assert.equal((await ask('read-overview-source', 'p1', 'marks')).value.unread[0].said, null);
  assert.equal((await ipc.handlers.get('read-overview-source')(null, 'p1', 'marks')).value.unread[0].said, 'Done', 'a phone has a switch of its own');
});

test('a project is seen or left, and the remote of one of its folders is chosen', async () => {
  const answers = { see: { sinceAt: null }, list: ['a choice'], choose: true };
  const { ask, calls } = register(answers);
  assert.deepEqual([await ask('see-project', 'p1', true), await ask('see-project', 'p1', 'yes'), await ask('see-project', 'p1')], [{ sinceAt: null }, { error: 'Say whether the project is in view.' }, { error: 'Say whether the project is in view.' }]);
  assert.deepEqual(await ask('get-chosen-remotes'), ['a choice']);
  calls.length = 0;
  const choice = { projectId: 'p1', service: 'github', path: '/work/one', remote: 'upstream' };
  const none = { error: 'Not a remote of a repository of the project.' };
  for (const wrong of [null, 'x', {}, { ...choice, projectId: '' }, { ...choice, service: 'gitea' }, { ...choice, path: 5 }, { ...choice, remote: '--upload-pack=x' }, { ...choice, remote: 'x'.repeat(201) }, { ...choice, path: '/etc' }]) assert.deepEqual(await ask('set-chosen-remote', wrong), none);
  assert.deepEqual(await ask('set-chosen-remote', { ...choice, projectId: 'p2' }), { error: 'There is no such project.' });
  assert.deepEqual(await ask('set-chosen-remote', { ...choice, path: '/work/detached' }, true), { ok: true }, 'an old choice of a folder that is gone is not handed over for ever');
  assert.deepEqual(calls, []);
  assert.deepEqual(await ask('set-chosen-remote', { ...choice, service: 'gitlab', more: 1 }), { ok: true });
  answers.choose = false;
  assert.deepEqual(await ask('set-chosen-remote', choice, true), { ok: true });
  assert.deepEqual(
    calls,
    [
      ['choose', { ...choice, service: 'gitlab' }, { isOld: false }],
      ['chosen', { ...choice, service: 'gitlab' }],
      ['choose', choice, { isOld: true }],
    ],
    'what changes nothing is told to nobody',
  );
});

test('a phone asks with the same methods, each argument checked before', async () => {
  const api = createRemoteApi({ getHandler: ipcRegistry.getHandler });
  const read = (opts) => api.call('read-overview-source', ['p1', 'marks', opts]);
  assert.deepEqual(await read(), { result: { state: 'error', message: 'The Overview is not running on this computer.' } });
  const answers = { save: { ok: true, revision: 1 }, see: { sinceAt: null }, choose: false, get: { own: false }, read: async () => ({ state: 'ready', value: { unread: [{ said: 'Done' }] }, readAt: 1 }) };
  const { ipc, calls } = register(answers);
  let global = {};
  const registry = fakeIpc();
  ipcRegistry.install(registry.ipcMain);
  for (const [channel, handler] of ipc.handlers) registry.ipcMain.handle(channel, handler);
  registry.ipcMain.handle('get-setting', async () => global);
  assert.equal((await read({ force: true })).result.value.unread[0].said, 'Done');
  global = { agentTextPhone: false };
  assert.equal((await read()).result.value.unread[0].said, null);
  const layout = { version: 1, items: DEFAULT_LAYOUT.items };
  const choice = { projectId: 'p1', service: 'github', path: process.platform === 'win32' ? 'C:\\work\\one' : '/work/one', remote: 'origin' };
  const good = [
    ['get-overview-layout', 'p1'],
    ['save-overview-layout', null, layout, 0],
    ['save-overview-layout', 'p1', layout, 3],
    ['reset-overview-layout', 'p1'],
    ['see-project', 'p1', false],
    ['set-chosen-remote', choice],
    ['set-chosen-remote', choice, true],
  ];
  for (const [method, ...args] of good) assert.ok('result' in (await api.call(method, args)), method);
  calls.length = 0;
  const [item] = layout.items;
  const wrong = [
    ['get-overview-layout', [''], 1],
    ['save-overview-layout', [5, layout, 0], 1],
    ['save-overview-layout', ['p1', { version: 2, items: [] }, 0], 2],
    ['save-overview-layout', ['p1', { version: 1, items: [{ ...item, x: 12 }] }, 0], 2],
    ['save-overview-layout', ['p1', layout, -1], 3],
    ['read-overview-source', ['p1', 'x'.repeat(41)], 2],
    ['read-overview-source', ['p1', 'plan', { force: 1 }], 3],
    ['see-project', ['p1', 'yes'], 2],
    ['set-chosen-remote', [{ ...choice, path: 'relative' }], 1],
    ['set-chosen-remote', [{ ...choice, service: 'gitea' }], 1],
    ['set-chosen-remote', [{ ...choice, more: 1 }], 1],
  ];
  for (const [method, args, at] of wrong) assert.deepEqual(await api.call(method, args), { error: `Wrong parameter ${at} for ${method}` });
  assert.deepEqual(calls, []);
});
