// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The apps outside Axiboard in the database (external/client-store.ts), and how
// the rest of the app names them (external/client-id.ts).
const { test } = require('node:test');
const assert = require('node:assert/strict');
const srcPaths = require('../testing/paths');
const { memoryDatabase } = require('../testing/memory-sqlite');

const { ExternalClients, forgetClientProjects } = require(srcPaths.file('src/main/external/client-store'));
const { clientIdOf, clientName, isClientId, isClientSession, readClientNames, startedFrom } = require(srcPaths.file('src/main/external/client-id'));

const SPEC = { name: 'Claude web', level: 'plan', readsContent: false, everyProject: false, projectIds: ['b', 'a'] };

function make({ database = memoryDatabase() } = {}) {
  const world = { now: 1000, changes: 0, database };
  world.clients = new ExternalClients(database, {
    changed: () => {
      world.changes += 1;
    },
    now: () => world.now,
  });
  return world;
}

test('a new app is listed with what it may do, and its token opens it', () => {
  const world = make();
  const { client, token } = world.clients.add(SPEC);
  assert.match(token, /^axb_[A-Za-z0-9_-]{43}$/);
  assert.deepEqual(client, { ...SPEC, id: client.id, createdAt: 1000, lastUsedAt: null });
  assert.deepEqual(world.clients.list(), [{ ...client, projectIds: ['a', 'b'] }]);
  assert.equal(world.clients.withToken(token).id, client.id);
  assert.equal(world.changes, 2, 'added, and used for the first time');
});

test('a new app has the time that was stored, with a clock that moves', () => {
  let time = 1000;
  const clients = new ExternalClients(memoryDatabase(), { changed: () => {}, now: () => time++ });
  const { client } = clients.add(SPEC);
  assert.equal(clients.list()[0].createdAt, client.createdAt);
});

test('the token is not kept: only its hash is', () => {
  const world = make();
  const { token } = world.clients.add(SPEC);
  const rows = world.database.prepare('SELECT * FROM external_clients').all();
  assert.equal(JSON.stringify(rows).includes(token.slice(4)), false);
  assert.match(rows[0].tokenHash, /^[0-9a-f]{64}$/);
});

test("what is no token, or nobody's, opens nothing", () => {
  const { clients } = make();
  clients.add(SPEC);
  for (const token of [undefined, null, 7, '', 'axb_short', `axb_${'x'.repeat(43)}`]) assert.equal(clients.withToken(token), null);
});

test('the last use is written once a minute at most', () => {
  const world = make();
  const { client, token } = world.clients.add(SPEC);
  const usedAt = (now) => {
    world.now = now;
    world.clients.withToken(token);
    return world.clients.get(client.id).lastUsedAt;
  };
  assert.deepEqual([usedAt(2000), usedAt(61_999), usedAt(62_000)], [2000, 2000, 62_000]);
});

test('a change replaces what an app may do; one with every project keeps no list', () => {
  const world = make();
  const { client } = world.clients.add(SPEC);
  assert.equal(world.clients.change(client.id, { ...SPEC, name: 'Phone', level: 'read', readsContent: true, projectIds: ['c'] }), true);
  assert.deepEqual(world.clients.get(client.id), { ...client, name: 'Phone', level: 'read', readsContent: true, projectIds: ['c'] });
  world.clients.change(client.id, { ...SPEC, everyProject: true });
  assert.deepEqual([world.clients.get(client.id).everyProject, world.clients.get(client.id).projectIds], [true, []]);
});

test('a renewed token replaces the one before, and a removed app has none', () => {
  const world = make();
  const { client, token } = world.clients.add(SPEC);
  const renewed = world.clients.renew(client.id);
  assert.equal(world.clients.withToken(token), null);
  assert.equal(world.clients.withToken(renewed).id, client.id);
  assert.equal(world.clients.remove(client.id), true);
  assert.equal(world.clients.withToken(renewed), null);
  assert.equal(world.database.prepare('SELECT COUNT(*) AS n FROM external_client_projects').get().n, 0);
});

test('an app there is not is not changed, renewed or removed, and nobody is told', () => {
  const world = make();
  assert.deepEqual([world.clients.change('x', SPEC), world.clients.renew('x'), world.clients.remove('x'), world.clients.get('x')], [false, null, false, null]);
  assert.equal(world.changes, 0);
});

test('a level of a later version is the least one', () => {
  const world = make();
  const { client } = world.clients.add(SPEC);
  world.database.prepare('UPDATE external_clients SET level = ?').run('everything');
  assert.equal(world.clients.get(client.id).level, 'read');
});

test('without options it has the clock and the chance of the computer', () => {
  const clients = new ExternalClients(memoryDatabase());
  const { client, token } = clients.add(SPEC);
  assert.ok(Math.abs(client.createdAt - Date.now()) < 60_000);
  assert.notEqual(clients.renew(client.id), token);
});

test('a project that is deleted leaves every app, also before there is one', () => {
  forgetClientProjects(memoryDatabase(), 'a');
  const world = make();
  const { client } = world.clients.add(SPEC);
  forgetClientProjects(world.database, 'a');
  assert.deepEqual(world.clients.get(client.id).projectIds, ['b']);
});

test("an app has an id of its own where a session's goes, and its name where the user reads", (t) => {
  t.after(() => readClientNames(() => null));
  assert.equal(clientName('client:c1'), 'An app outside Axiboard', 'before the names are known');
  readClientNames((id) => (id === 'c1' ? 'Claude web' : null));
  assert.equal(clientIdOf('c1'), 'client:c1');
  assert.deepEqual(['client:c1', 'c1', null, 5].map(isClientId), [true, false, false, false]);
  assert.deepEqual(['client:c1', 'client:gone', 'c1', null].map(clientName), ['Claude web', 'An app outside Axiboard', null, null]);
  assert.deepEqual(startedFrom('client:c1'), { launchedBy: 'client:c1', launchedFrom: 'Claude web' });
  assert.deepEqual([startedFrom('s1'), startedFrom(null), startedFrom('')], [{ launchedBy: 's1' }, { launchedBy: null }, { launchedBy: null }]);
  assert.deepEqual(
    [startedFrom('user:phone'), startedFrom('user:voice')],
    [
      { launchedBy: null, origin: 'phone' },
      { launchedBy: null, origin: 'voice' },
    ],
    'the user, from elsewhere than the window',
  );
  assert.deepEqual(startedFrom('user:watch'), { launchedBy: null }, 'an origin of a newer version is still the user');
});

test("a session is an app's by its launch, or by what was kept of it", () => {
  assert.equal(isClientSession({ launchedBy: 'client:c1' }, null), true);
  assert.equal(isClientSession(undefined, { launchedBy: 'client:c1' }), true);
  assert.equal(isClientSession({ launchedBy: 's1' }, { launchedBy: null }), false);
  assert.equal(isClientSession(null, undefined), false);
});
