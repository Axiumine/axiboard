// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The installers in the database (src/main/installers/store.ts): the app's own
// entries come from its JSON until the user changes or deletes one, the user's
// are kept beside them, and so is how the last run of each ended.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const paths = require('../testing/paths');
const { memoryDatabase } = require('../testing/memory-sqlite');

const { InstallerStore } = require(paths.file('src/main/installers/store'));

const ONE = { url: 'https://github.com/app/one', description: 'One.', category: 'Design' };
const TWO = { url: 'https://github.com/app/two', description: 'Two.', category: 'Tools' };
const MINE = { url: 'https://github.com/me/mine', description: 'Mine.', category: 'Games' };
const ID_ONE = 'default:github.com/app/one';
const ID_TWO = 'default:github.com/app/two';

function setup({ db = memoryDatabase(), defaults = [ONE, TWO] } = {}) {
  let ids = 0;
  let clock = 1000;
  return { db, store: new InstallerStore(db, { defaults, newId: () => `own-${++ids}`, now: () => ++clock }) };
}
const shown = (store) => store.list().map(({ url, origin }) => `${url.split('.com/')[1]} ${origin}`);

test("a new database has the app's entries, in the order of the JSON", () => {
  const { store } = setup();
  assert.deepEqual(store.list(), [
    { id: ID_ONE, origin: 'default', ...ONE },
    { id: ID_TWO, origin: 'default', ...TWO },
  ]);
  assert.equal(store.changedDefaults(), 0);
});

test('without entries given, they are the ones of default-installers.json', () => {
  const packed = require(paths.file('src/common/installers/default-installers.json')).installers;
  assert.deepEqual(
    new InstallerStore(memoryDatabase()).list().map(({ url }) => url),
    packed.map(({ url }) => url),
  );
});

test("the user's entries come after, in the order they were added", () => {
  const { store } = setup();
  assert.deepEqual(store.save(null, MINE), { ok: true, id: 'own-1' });
  assert.equal(store.save(null, { ...MINE, url: 'https://a.dev/tool' }).ok, true);
  assert.deepEqual(shown(store).slice(0, 3), ['app/one default', 'app/two default', 'me/mine own']);
  assert.deepEqual(store.list()[2], { id: 'own-1', origin: 'own', ...MINE });
  assert.equal(store.list()[3].url, 'https://a.dev/tool');
  assert.equal(store.changedDefaults(), 0);
});

test('an entry changed keeps its place and its id', () => {
  const { store } = setup();
  store.save(null, MINE);
  assert.deepEqual(store.save(ID_ONE, { ...ONE, description: 'Better.' }), { ok: true, id: ID_ONE });
  assert.deepEqual(store.save('own-1', { ...MINE, category: 'tools' }), { ok: true, id: 'own-1' });
  assert.deepEqual(store.list()[0], { id: ID_ONE, origin: 'changed', ...ONE, description: 'Better.' });
  assert.equal(store.list()[2].category, 'Tools', 'spelled as the category there is');
  assert.equal(store.changedDefaults(), 1);
});

test('a wrong entry, a link that is there already and an entry that is gone are refused', () => {
  const { store } = setup();
  assert.match(store.save(null, { ...MINE, url: 'http://x.dev' }).error, /https/);
  assert.match(store.save(null, { ...MINE, url: 'https://github.com/APP/one.git' }).error, /already in the list/);
  assert.match(store.save(ID_ONE, { ...ONE, url: TWO.url }).error, /already in the list/);
  assert.match(store.save('own-9', MINE).error, /not in the list any more/);
  assert.deepEqual(shown(store), ['app/one default', 'app/two default']);
});

test("an entry deleted is gone, the app's too, until the defaults are restored", () => {
  const { store } = setup();
  store.save(null, MINE);
  store.save(ID_TWO, { ...TWO, description: 'Changed.' });
  assert.equal(store.remove(ID_ONE), true);
  assert.equal(store.remove(ID_ONE), false);
  assert.deepEqual(shown(store), ['app/two changed', 'me/mine own']);
  assert.equal(store.changedDefaults(), 2);
  store.restoreDefaults();
  assert.deepEqual(shown(store), ['app/one default', 'app/two default', 'me/mine own']);
  assert.equal(store.list()[1].description, 'Two.');
  assert.equal(store.remove('own-1'), true);
  assert.deepEqual(shown(store), ['app/one default', 'app/two default']);
});

test('a changed entry can be deleted too, and one deleted can be added again by hand', () => {
  const { store } = setup();
  store.save(ID_ONE, { ...ONE, description: 'Changed.' });
  store.remove(ID_ONE);
  assert.deepEqual(shown(store), ['app/two default']);
  assert.equal(store.save(null, ONE).ok, true);
  assert.deepEqual(shown(store), ['app/two default', 'app/one own']);
  store.restoreDefaults();
  assert.deepEqual(shown(store), ['app/two default', 'app/one own'], 'never twice in the list');
});

test('a newer app brings its new entries, and keeps what the user did', () => {
  const { db, store } = setup();
  store.save(null, MINE);
  store.remove(ID_ONE);
  store.save(ID_TWO, { ...TWO, description: 'Changed.' });
  const THREE = { ...ONE, url: 'https://github.com/app/three' };
  const newer = setup({ db, defaults: [{ ...ONE, description: 'New words.' }, { ...TWO, description: 'New words.' }, THREE, { ...MINE, description: 'The app has it now.' }] }).store;
  assert.deepEqual(shown(newer), ['app/two changed', 'app/three default', 'me/mine own']);
  assert.equal(newer.list()[0].description, 'Changed.');
});

test('an entry the app no longer brings stays when the user changed it', () => {
  const { db, store } = setup();
  store.save(ID_ONE, { ...ONE, description: 'Changed.' });
  store.remove(ID_TWO);
  const newer = setup({ db, defaults: [] }).store;
  assert.deepEqual(shown(newer), ['app/one own']);
  assert.equal(newer.changedDefaults(), 0);
  newer.restoreDefaults();
  assert.deepEqual(shown(newer), ['app/one own']);
});

test('several entries are added at once', () => {
  const { store } = setup();
  store.addAll([MINE, { ...MINE, url: 'https://a.dev/x', category: 'DESIGN' }]);
  assert.deepEqual(
    store
      .list()
      .slice(2)
      .map(({ id, category }) => [id, category]),
    [
      ['own-1', 'Games'],
      ['own-2', 'Design'],
    ],
  );
  assert.deepEqual(
    store.own().map(({ id }) => id),
    ['own-1', 'own-2'],
  );
});

test('the last run of an entry is kept, and goes with it', () => {
  const { store } = setup();
  const run = { status: 'running', cli: 'claude', folder: '/shop', summary: '', startedAt: 5, endedAt: null };
  store.save(null, MINE);
  store.setRun('own-1', run);
  store.setRun(ID_ONE, run);
  store.setRun('own-1', { ...run, status: 'installed', summary: 'Done.', endedAt: 9 });
  assert.deepEqual(store.runs(), { 'own-1': { ...run, status: 'installed', summary: 'Done.', endedAt: 9 }, [ID_ONE]: run });
  store.remove('own-1');
  assert.deepEqual(Object.keys(store.runs()), [ID_ONE]);
});

test('a run the app left half done is interrupted at the next start', () => {
  const { db, store } = setup();
  const run = { cli: 'claude', folder: '/shop', summary: '', startedAt: 5, endedAt: null };
  store.setRun(ID_ONE, { ...run, status: 'running' });
  store.setRun(ID_TWO, { ...run, status: 'waiting' });
  store.setRun('own-1', { ...run, status: 'installed', endedAt: 6 });
  const next = setup({ db }).store;
  assert.equal(next.runs()[ID_ONE].status, 'running', 'a second app only hands over to the first');
  next.interruptRuns();
  const runs = next.runs();
  assert.deepEqual([runs[ID_ONE].status, runs[ID_TWO].status, runs['own-1'].status], ['interrupted', 'interrupted', 'installed']);
  assert.equal(runs[ID_ONE].endedAt, 1001);
  assert.equal(runs['own-1'].endedAt, 6);
});
