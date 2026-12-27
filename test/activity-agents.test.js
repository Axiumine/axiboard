// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What is kept of Claude Code's subagents (src/main/activity/agent-meta.ts): read from the file beside the transcript, told with
// their actions, counted and searched by type, and deleted with the rest of the activity.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { at, by, call, commit, plain, activityDb } = require('../testing/activity-rig');
const { memoryDatabase } = require('../testing/memory-sqlite');
const paths = require('../testing/paths');

const { agentMetaOf } = require(paths.file('src/main/activity/agent-meta'));
const { forgetBefore } = require(paths.file('src/main/activity/forget'));
const { searchOf } = require(paths.file('src/main/activity/ipc'));
const { ActivityScan } = require(paths.file('src/main/activity/scan'));
const { ActivityService } = require(paths.file('src/main/activity/service'));

const APP = '/Users/demo/app';
const EXPLORE = { type: 'Explore', task: 'Find the parser', model: 'model-a' };

function folder(t) {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'activity-agents-')));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
}

const write = (file, text) => {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, text);
  return file;
};

test('the file beside a transcript says the type, the task in one line and the model', (t) => {
  const dir = folder(t);
  const transcript = path.join(dir, 'agent-a.jsonl');
  const metaOf = (meta) => {
    write(path.join(dir, 'agent-a.meta.json'), typeof meta === 'string' ? meta : JSON.stringify(meta));
    return agentMetaOf(transcript);
  };
  assert.equal(agentMetaOf(transcript), null, 'no file');
  assert.deepEqual(metaOf({ agentType: 'Explore', description: ' Find\n  the parser ', model: 'model-a', finished: true }), EXPLORE);
  assert.deepEqual(metaOf({ agentType: 'Explore', description: 7 }), { type: 'Explore', task: null, model: null });
  for (const none of [{ finished: true }, { agentType: '  ' }, 'not json', 'null', '[1]']) assert.equal(metaOf(none), null, JSON.stringify(none));
  assert.equal(agentMetaOf('opencode:s1'), null);
});

test('the task is masked and cut before it is kept', (t) => {
  const dir = folder(t);
  write(path.join(dir, 'agent-a.meta.json'), JSON.stringify({ agentType: 'x'.repeat(150), description: `Deploy with --token abc123secret ${'y'.repeat(300)}` }));
  const { type, task } = agentMetaOf(path.join(dir, 'agent-a.jsonl'));
  assert.equal(type, `${'x'.repeat(99)}…`);
  assert.ok(task.startsWith('Deploy with --token *** yyy'), task);
  assert.equal(task.length, 200);
  assert.ok(task.endsWith('…'));
});

const callLine = (id, command) => `${JSON.stringify({ type: 'assistant', timestamp: '2026-12-01T10:00:00.000Z', message: { content: [{ type: 'tool_use', id, name: 'Bash', input: { command } }] } })}\n`;

test('the worker keeps what the file says of a subagent with its actions, and nothing of one with none', async (t) => {
  const dir = folder(t);
  const file = write(path.join(dir, 's1.jsonl'), callLine('a', 'ls'));
  const agent = (name, lines, meta) => {
    write(path.join(dir, 's1', 'subagents', `agent-${name}.jsonl`), lines);
    if (meta) write(path.join(dir, 's1', 'subagents', `agent-${name}.meta.json`), JSON.stringify(meta));
  };
  agent('ex', callLine('b', 'pwd'), { agentType: 'Explore', description: 'Find the parser', model: 'model-a' });
  agent('bare', callLine('c', 'id'));
  agent('idle', `${JSON.stringify({ type: 'user', timestamp: '2026-12-01T10:00:00.000Z', message: { content: 'hello' } })}\n`, { agentType: 'Plan' });
  const { database, store } = activityDb();
  const scan = new ActivityScan({
    store,
    rest: async () => undefined,
    log: console,
    getHarness: () => ({ id: 'claude', available: () => false, transcriptPath: (row) => row.sessionFile }),
    db: { listProjects: () => [{ id: 'p1', root: dir }], getAllMeta: () => new Map(), getAllCached: () => [{ sessionId: 's1', folder: 'f', projectPath: dir, runtime: 'claude', sessionFile: file }] },
  });
  scan.note();
  await scan.work(1000);
  assert.deepEqual(plain(database.prepare('SELECT * FROM activity_agents').all()), [{ sessionId: 's1', agent: 'ex', ...EXPLORE }]);
});

/** A session with its own action, two subagents of one type and one of no known type. */
function world() {
  const service = new ActivityService({
    database: memoryDatabase(),
    todosOf: () => [],
    progress: () => null,
    db: { listProjects: () => [{ id: 'p1', root: APP }], getAllMeta: () => new Map(), getMeta: () => null, getCachedSessionInfo: () => null },
  });
  const { store } = service;
  const keep = (sessionId, agent, events, subagent) => {
    const cursor = store.open(`/t/${sessionId}-${agent}.jsonl`, { sessionId, agent, head: 'h', size: 10 });
    store.commit({ ...cursor, offset: 10, stamp: 's' }, { sessionId, cli: 'claude', projectPath: APP, title: sessionId }, events, subagent);
  };
  commit(store, { sessionId: 's1' }, [call('m', at(1), 'Bash', 'ls')]);
  keep('s1', 'e1', [by('e1', call('a', at(2), 'Bash', 'pwd')), { kind: 'result', id: 'a', at: at(2), state: 'error' }], EXPLORE);
  keep('s1', 'e2', [by('e2', call('b', at(3), 'Read', 'a.js'))], { type: 'Explore', task: null, model: null });
  keep('s1', 'u1', [by('u1', call('c', at(4), 'Bash', 'id'))]);
  keep('s2', 'r1', [by('r1', call('d', at(5), 'Bash', 'ls'))], { type: 'code-reviewer', task: 'Review', model: null });
  return { service, keep };
}

const targets = (page) => page.actions.map(({ target }) => target);

test('an action says what is known of the subagent that did it', () => {
  const { service } = world();
  const actions = plain(service.search('p1', { sessionId: 's1' })).actions;
  assert.deepEqual(
    actions.map(({ agent, subagent }) => [agent, subagent]),
    [
      [null, undefined],
      ['e1', EXPLORE],
      ['e2', { type: 'Explore', task: null, model: null }],
      ['u1', undefined],
    ],
  );
});

test('a search asks for the main agent, a type of subagent, or those of no known type', () => {
  const { service } = world();
  const of = (agentType) => targets(service.search('p1', { sessionId: 's1', agentType }));
  assert.deepEqual(of(':main'), ['ls']);
  assert.deepEqual(of('Explore'), ['pwd', 'a.js']);
  assert.deepEqual(of(':other'), ['id']);
  assert.deepEqual(of('code-reviewer'), []);
});

test('a first page counts the subagents of all it is about, whatever else is asked; a next one does not', () => {
  const { service } = world();
  const agents = (search) => plain(service.search('p1', search)).agents;
  const all = [
    { type: 'Explore', count: 2, errors: 1 },
    { type: null, count: 1, errors: 0 },
    { type: 'code-reviewer', count: 1, errors: 0 },
  ];
  assert.deepEqual(agents({ limit: 1 }), all);
  assert.deepEqual(agents({ text: 'nothing', agentType: ':main', state: 'error' }), all);
  assert.deepEqual(agents({ sessionId: 's2' }), [{ type: 'code-reviewer', count: 1, errors: 0 }]);
  assert.deepEqual(agents({ since: at(3), until: at(4) }), [{ type: 'Explore', count: 1, errors: 0 }]);
  assert.deepEqual(agents({ sessionId: 'elsewhere' }), []);
  assert.equal(agents({ after: 1 }), undefined);
});

test('a later read keeps what the file no longer says', () => {
  const { service, keep } = world();
  keep('s1', 'e1', [], { type: null, task: null, model: 'model-b' });
  assert.deepEqual(service.search('p1', { sessionId: 's1' }).actions[1].subagent.model, 'model-b');
  assert.equal(service.search('p1', { sessionId: 's1' }).actions[1].subagent.type, 'Explore');
});

test('a subagent goes with its last action, and with the index of its project', () => {
  const { service } = world();
  assert.equal(service.queries.agents({ sessionIds: ['s1', 's2'] }).length, 3);
  service.saveSetting('p1', 'index', 'off');
  assert.deepEqual(service.queries.agents({ sessionIds: ['s1', 's2'] }), []);
});

test('deleting the past of a project deletes the subagents it leaves with nothing', async () => {
  const database = memoryDatabase();
  const service = new ActivityService({ database, todosOf: () => [], progress: () => null, db: {} });
  for (const [agent, day] of [
    ['old', 1],
    ['new', 5],
  ]) {
    const cursor = service.store.open(`/t/${agent}`, { sessionId: 's1', agent, head: 'h', size: 10 });
    service.store.commit({ ...cursor, stamp: 's' }, { sessionId: 's1', cli: 'claude', projectPath: APP, title: null }, [by(agent, call(agent, at(day), 'Bash', 'ls'))], EXPLORE);
  }
  await forgetBefore(database, { sessionIds: ['s1'], before: at(3) }, async () => undefined);
  assert.deepEqual(plain(database.prepare('SELECT agent FROM activity_agents').all()), [{ agent: 'new' }]);
  service.store.forget(['s1']);
  assert.deepEqual(plain(database.prepare('SELECT agent FROM activity_agents').all()), []);
});

test('the pages may ask for an agent', () => {
  assert.deepEqual(searchOf({ agentType: ' Explore ' }), { agentType: 'Explore' });
  assert.deepEqual(searchOf({ agentType: 3 }), {});
});

test('the subagents are counted from an index alone, so a long history does not hold the app up', (t) => {
  const database = memoryDatabase();
  const prepare = t.mock.method(database, 'prepare');
  const { queries } = new ActivityService({ database, todosOf: () => [], progress: () => null, db: {} });
  assert.deepEqual(queries.agents({ sessionIds: [] }), []);
  const counting = prepare.mock.calls.map(({ arguments: [sql] }) => sql).find((sql) => sql.includes('GROUP BY g.type'));
  const plan = database.prepare(`EXPLAIN QUERY PLAN ${counting}`).all({ ids: '[]', since: '', until: '9' });
  assert.match(plan.map((step) => Object(step).detail).join('\n'), /activity_actions USING COVERING INDEX activity_actions_agents/);
});
