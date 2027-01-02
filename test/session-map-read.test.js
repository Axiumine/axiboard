// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the map of the sessions reads of the computer (src/main/session-map, ipc/session-map.ts).
const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const paths = require('../testing/paths');
const { memoryDatabase } = require('../testing/memory-sqlite');

const src = (name) => require(paths.file(`src/main/${name}`));
const { ActivityStore } = src('activity/store.ts');
const { AgentStore } = src('agents/store.ts');
const { cameFrom, filesMade, modelsOf, titlesOf } = src('session-map/made.ts');
const { SessionPages } = src('session-map/pages.ts');
const { register } = src('ipc/session-map.ts');
const { emit } = src('broadcast.ts');

const at = (minute) => `2026-05-02T10:${String(minute).padStart(2, '0')}:00.000Z`;

function database() {
  const db = memoryDatabase();
  return { db, activity: new ActivityStore(db), agents: new AgentStore(db) };
}

/** One action of a session on a file. */
function wrote(db, sessionId, target, { minute = 0, tool = 'Edit', state = 'ok' } = {}) {
  db.prepare("INSERT INTO activity_actions (fileId, sessionId, callId, at, tool, target, state) VALUES (1, ?, 'c', ?, ?, ?, ?)").run(sessionId, at(minute), tool, target, state);
}

describe('the files', () => {
  it('are those a session wrote, the last ones first, once each', () => {
    const { db } = database();
    wrote(db, 's1', '/work/app/src/total.ts', { minute: 1 });
    wrote(db, 's1', '/work/app/src/total.ts', { minute: 5 });
    wrote(db, 's1', 'C:\\work\\README.md', { minute: 3, tool: 'Write' });
    for (const [target, more] of [['/work/app/failed.ts', { state: 'error' }], ['/work/app/read.ts', { tool: 'Read' }], ['/tmp/draft.ts'], ['/private/var/folders/x/y.ts'], ['']]) wrote(db, 's1', target, more);
    wrote(db, 'other', '/work/app/other.ts');
    assert.deepEqual(filesMade(db, ['s1']), [
      { id: 's1:/work/app/src/total.ts', sessionId: 's1', kind: 'file', name: 'total.ts', place: '/work/app/src/total.ts', note: '2 changes', at: Date.parse(at(5)) },
      { id: 's1:C:\\work\\README.md', sessionId: 's1', kind: 'document', name: 'README.md', place: 'C:\\work\\README.md', note: '1 change', at: Date.parse(at(3)) },
    ]);
  });

  it('are five of a session, with a card for the others', () => {
    const { db } = database();
    for (let n = 0; n < 6; n += 1) wrote(db, 'six', `/w/${n}.ts`, { minute: n });
    for (let n = 0; n < 9; n += 1) wrote(db, 'nine', `/w/${n}.ts`, { minute: n });
    const made = filesMade(db, ['six', 'nine']);
    assert.deepEqual(
      made.filter(({ sessionId }) => sessionId === 'six').map(({ name }) => name),
      ['5.ts', '4.ts', '3.ts', '2.ts', '1.ts', '1 more file'],
    );
    const more = made.find(({ id }) => id === 'nine:more');
    assert.deepEqual([more.kind, more.name, more.place, more.at], ['more', '4 more files', '', null]);
  });
});

describe('where a session comes from', () => {
  it('is the one it continues, the one it was asked from, or the one of its agent', () => {
    const { db, activity, agents } = database();
    const link = (sessionId, how, fromSessionId) => agents.links.linkSession({ sessionId, profileId: 'a', profileName: 'A', revision: 1, how, fromSessionId, projectId: null, choices: null, toolLimit: null, startedAt: at(0) });
    for (const sessionId of ['next', 'asked']) activity.addHandoff({ sessionId, fromSessionId: 'first', projectId: null, title: 't', at: at(0) });
    link('asked', 'asked', 'first');
    link('called', 'called', 'lead');
    link('alone', 'started', null);
    assert.deepEqual(cameFrom(db), {
      next: { sessionId: 'first', link: 'continued' },
      asked: { sessionId: 'first', link: 'asked' },
      called: { sessionId: 'lead', link: 'started' },
    });
  });

  it('has the last model of a session, and the title of one that is in no list', () => {
    const { db } = database();
    const used = db.prepare('INSERT INTO activity_usage (fileId, sessionId, model, day, input, output, cacheRead, cacheWrite, responses, costUsd) VALUES (1, ?, ?, ?, 0, 0, 0, 0, 0, 0)');
    used.run('s1', 'opus', '2026-05-02');
    used.run('s1', 'sonnet', '2026-05-01');
    used.run('s2', 'opus', '2026-05-01');
    const known = db.prepare("INSERT INTO activity_sessions (sessionId, cli, title, startedAt, endedAt) VALUES (?, 'claude', ?, '', '')");
    known.run('gone', 'Plan the work');
    known.run('unnamed', null);
    assert.deepEqual(modelsOf(db, ['s1']), { s1: 'opus' });
    assert.deepEqual(titlesOf(db, ['gone', 'unnamed', 'never']), { gone: 'Plan the work' });
  });
});

describe('the pages', () => {
  const process = (pid, ppid, name) => [pid, { pid, ppid, name, rssBytes: 0, cpu: 0 }];
  const TABLE = new Map([process(10, 1, 'claude'), process(11, 10, 'zsh'), process(12, 11, 'vite'), process(20, 1, 'codex'), process(99, 1, 'postgres')]);
  const answer = (type, status = 200) => ({ status, headers: new Headers(type ? { 'content-type': type } : {}), body: { cancel: async () => undefined } });

  function rig({
    ports,
    answers,
    running = [
      { id: 's1', pid: 10 },
      { id: 's2', pid: 20 },
    ],
  }) {
    const world = { ports, answers, asked: [] };
    world.pages = new SessionPages({
      running: () => running,
      snapshot: async () => TABLE,
      openPorts: async () => world.ports,
      fetch: async (address) => {
        world.asked.push(address);
        const given = world.answers[new URL(address).port];
        if (!given) throw new Error('socket hang up');
        return given;
      },
    });
    return world;
  }

  it('are what the programs of a session serve, when it is a page', async () => {
    const ports = [12, 12, 20, 99].map((pid, n) => ({ pid, port: [5173, 5173, 4000, 5432][n] }));
    const { pages, asked } = rig({ ports: [...ports, { pid: 12, port: 9229 }, { pid: 12, port: 3001 }, { pid: 12, port: 3002 }], answers: { 3002: answer(null), 5173: answer('text/html; charset=utf-8'), 4000: answer(null, 302), 3001: answer('application/json') } });
    assert.deepEqual(await pages.list(), [
      { id: 's1:port-5173', sessionId: 's1', kind: 'page', name: 'localhost:5173', place: 'http://localhost:5173', note: 'vite', at: null },
      { id: 's2:port-4000', sessionId: 's2', kind: 'page', name: 'localhost:4000', place: 'http://localhost:4000', note: 'codex', at: null },
    ]);
    assert.ok(!asked.some((address) => address.includes('5432')), 'no session started it');
  });

  it('are asked once while their program runs; one that did not answer is asked again', async () => {
    const world = rig({
      ports: [
        { pid: 12, port: 5173 },
        { pid: 20, port: 4000 },
      ],
      answers: { 5173: answer('text/html') },
    });
    assert.equal((await world.pages.list()).length, 1);
    world.answers[4000] = { ...answer('text/html'), body: null };
    assert.equal((await world.pages.list()).length, 2);
    assert.deepEqual(
      world.asked.map((address) => new URL(address).port),
      ['5173', '4000', '4000'],
    );
    world.ports = [];
    assert.deepEqual(await world.pages.list(), []);
    world.ports = [{ pid: 12, port: 5173 }];
    world.answers[5173] = answer('text/plain');
    assert.deepEqual(await world.pages.list(), [], 'the port is another program’s now');
  });

  it('are not looked for when nothing runs', async () => {
    const { pages } = rig({ ports: null, answers: {}, running: [] });
    assert.deepEqual(await pages.list(), []);
  });
});

describe('the answer', () => {
  it('has all of it for the sessions on the map, and follows one that changes its id', async () => {
    const { db, activity, agents } = database();
    agents.asks.add({ profile: { id: 'dba', name: 'Database', cli: 'codex' }, callerId: 's1', projectId: null, question: 'q' })('answered');
    wrote(db, 's1', '/w/a.ts');
    activity.addHandoff({ sessionId: 's2', fromSessionId: 's1', projectId: null, title: 't', at: at(0) });
    db.prepare("INSERT INTO activity_sessions (sessionId, cli, title, startedAt, endedAt) VALUES ('gone', 'claude', 'Old', '', '')").run();
    const page = (sessionId) => ({ id: `${sessionId}:port-1`, sessionId, kind: 'page' });
    const handlers = {};
    register({ handle: (channel, run) => (handlers[channel] = run) }, { database: db, pages: { list: async () => [page('s1'), page('hidden')] } });
    const read = (...args) => handlers['get-session-map'](null, ...args);
    const answer = await read(['s1', 7], ['gone']);
    assert.deepEqual(
      answer.things.map(({ id }) => id),
      ['s1:port-1', 's1:/w/a.ts'],
    );
    assert.deepEqual([answer.questions[0].sessionId, answer.from.s2.sessionId, answer.models, answer.titles], ['s1', 's1', {}, { gone: 'Old' }]);
    emit('session-forked', 's1', 's1-next');
    emit('projects-changed');
    const after = await read(undefined, null);
    assert.deepEqual([after.things, after.questions[0].sessionId, after.titles], [[], 's1-next', {}]);
  });
});
