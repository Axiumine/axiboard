// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// search_sessions: where it looks, with the three values of "What sessions can
// read of other sessions", and what it says of each session it finds.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { addSession, createManageApp, createWorld } = require('../testing/manage-app');

/** A world whose index holds `texts` ({ id: [title, body] }) and answers as the real one, apart from the order. */
function worldWith(texts, settings) {
  const world = createWorld(settings);
  world.queries = [];
  world.found = ({ query, limit, sessionIds, titleOnly }) => {
    world.queries.push({ sessionIds, titleOnly });
    return Object.entries(texts)
      .filter(([id]) => !sessionIds || sessionIds.includes(id))
      .map(([id, [title, body]]) => ({ id, inTitle: title.includes(query), text: body.includes(query) ? body : '' }))
      .filter((hit) => hit.inTitle || (!titleOnly && hit.text))
      .slice(0, limit);
  };
  return world;
}

const TEXTS = {
  child: ['Child', 'the parser is slow'],
  neighbour: ['parser work', 'the parser was rewritten'],
  stranger: ['parser of the shop', 'a parser'],
  lead: ['Lead', 'nothing'],
};
const found = (result) => Object.fromEntries(result.sessions.map((hit) => [hit.sessionId, hit.text]));

test('with the squad only: the messages of the squad, and the titles of the project', async () => {
  const app = createManageApp(worldWith(TEXTS));
  const result = await app.use('search_sessions', { query: 'parser' });
  assert.deepEqual(found(result), { child: 'the parser is slow', neighbour: undefined });
  assert.equal(result.searched, 'What was said in your squad, and the titles of your project.');
  assert.deepEqual(
    result.sessions.find((hit) => hit.sessionId === 'child'),
    {
      sessionId: 'child',
      name: 'dev',
      title: 'Title of child',
      cli: 'claude',
      projectId: 'app',
      projectName: 'App',
      folder: '/Users/demo/app',
      launchedBy: 'lead',
      state: 'idle',
      modified: '2026-01-02T03:04:05.000Z',
      text: 'the parser is slow',
    },
  );
});

test('with the project: titles and messages of the project, the archived too', async () => {
  const world = worldWith({ ...TEXTS, 'put-away': ['x', 'an old parser'] }, { agentSessionsRead: 'project' });
  addSession(world, 'put-away', { live: null, archived: 1 });
  const result = await createManageApp(world).use('search_sessions', { query: 'parser' });
  assert.deepEqual(found(result), { child: 'the parser is slow', neighbour: 'the parser was rewritten', 'put-away': 'an old parser' });
  assert.equal(result.searched, 'Your project.');
  assert.equal(result.sessions.find((hit) => hit.sessionId === 'put-away').archived, true);
});

test('with every project: all of them, or one by its name', async () => {
  const app = createManageApp(worldWith(TEXTS, { agentSessionsRead: 'all' }));
  const all = await app.use('search_sessions', { query: 'parser' });
  assert.deepEqual([Object.keys(found(all)).sort(), all.searched], [['child', 'neighbour', 'stranger'], 'Every project.']);
  const shop = await app.use('search_sessions', { query: 'parser', project: 'Shop' });
  assert.deepEqual([Object.keys(found(shop)), shop.searched], [['stranger'], 'The project Shop.']);
});

test("another project needs the user's word, and the limit holds over titles and messages together", async () => {
  const app = createManageApp(worldWith(TEXTS));
  assert.equal(await app.refused('search_sessions', { query: 'parser', project: 'Shop' }), 'Sessions can look at their own project only. The user decides what sessions can read in Settings › CLIs & sessions.');
  assert.equal((await app.use('search_sessions', { query: 'parser', limit: 1 })).sessions.length, 1);
  assert.deepEqual((await app.use('search_sessions', { query: 'parser', project: 'App' })).sessions.length, 2);
});

test('a session in no project looks in its squad only', async () => {
  const world = worldWith({ ...TEXTS, loose: ['parser', ''] });
  addSession(world, 'loose', { project: null, folder: '/Users/demo/loose' });
  const app = createManageApp(world);
  const result = await app.use('search_sessions', { query: 'parser' }, 'loose');
  assert.deepEqual([Object.keys(found(result)), result.searched], [['loose'], 'What was said in your squad, and the titles of your project.']);
});

test('under three characters nothing can be found, and it says so', async () => {
  const app = createManageApp(worldWith(TEXTS));
  assert.equal(await app.refused('search_sessions', { query: 'ab' }), '"query" must be text of 3 to 200 characters.');
  assert.equal(await app.refused('search_sessions', { query: '  a  ' }), '"query" must be text of 3 to 200 characters.');
});
