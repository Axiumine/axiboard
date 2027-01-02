// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The questions to agents that are kept for the map of the sessions (agents/asks.ts).
const test = require('node:test');
const assert = require('node:assert/strict');
const paths = require('../testing/paths');
const { memoryDatabase } = require('../testing/memory-sqlite');

const { AgentAsks } = require(paths.file('src/main/agents/asks.ts'));
const { createAgentTables } = require(paths.file('src/main/agents/schema.ts'));

const AT = new Date('2026-05-02T10:00:00Z');
const later = (minutes) => new Date(AT.getTime() + minutes * 60_000);

function setup() {
  const db = memoryDatabase();
  createAgentTables(db);
  return { db, asks: new AgentAsks(db) };
}
const ask = (question, more = {}) => ({ profile: { id: 'dba', name: 'Database', cli: 'codex' }, callerId: 's1', projectId: 'p1', question, ...more });

test('a question waits, then says whether its answer came', () => {
  const { asks } = setup();
  const first = asks.add(ask('Which columns\n hold money?'), AT);
  const second = asks.add(ask('And now?', { callerId: 's2', projectId: null }), later(1));
  const of = () => asks.list(later(2).getTime()).map(({ sessionId, text, outcome }) => [sessionId, text, outcome]);
  assert.deepEqual(of(), [
    ['s1', 'Which columns hold money?', 'waiting'],
    ['s2', 'And now?', 'waiting'],
  ]);
  first('answered');
  second('failed');
  assert.deepEqual(
    of().map(([, , outcome]) => outcome),
    ['answered', 'failed'],
  );
  const [{ agent, cli, at }] = asks.list();
  assert.deepEqual([agent, cli, at], [{ id: 'dba', name: 'Database' }, 'codex', AT.getTime()]);
});

test('a long question is cut, and its secrets are masked', () => {
  const { asks } = setup();
  // nosemgrep: ajinabraham.njsscan.generic.hardcoded_secrets.node_secret -- made up, to see that it is masked
  const token = `ghp_${'a1B2'.repeat(9)}`;
  asks.add(ask(`Is ${token} right? ${'word '.repeat(80)}`));
  const [{ text }] = asks.list();
  assert.ok(!text.includes(token));
  assert.ok(text.length <= 200 && text.endsWith('…'), text);
});

test('one that waits for too long was left by an app that quit', () => {
  const { asks } = setup();
  asks.add(ask('Still there?'), AT);
  assert.equal(asks.list(later(14).getTime())[0].outcome, 'waiting');
  assert.equal(asks.list(later(16).getTime())[0].outcome, 'failed');
});

test('an agent has the name it has now, or the one it had when it was deleted', () => {
  const { db, asks } = setup();
  asks.add(ask('q'));
  const columns = db
    .prepare('PRAGMA table_info(agent_profiles)')
    .all()
    .filter(({ notnull, dflt_value: value, name }) => notnull && value === null && name !== 'id' && name !== 'name');
  const names = columns.map(({ name }) => `"${name}"`);
  db.prepare(`INSERT INTO agent_profiles (id, name, ${names.join(', ')}) VALUES ('dba', 'Renamed', ${columns.map(() => "'1'").join(', ')})`).run();
  assert.equal(asks.list()[0].agent.name, 'Renamed');
});

test('the questions follow a session that changes its id, and the oldest go first', () => {
  const { db, asks } = setup();
  asks.add(ask('q'), AT);
  asks.rekey('s1', 's9');
  assert.equal(asks.list()[0].sessionId, 's9');
  const fill = db.prepare("INSERT INTO agent_asks VALUES (?, 's', NULL, 'a', 'A', 'claude', 'q', 'answered', ?)");
  for (let n = 0; n < 1000; n += 1) fill.run(`n${n}`, later(n + 1).toISOString());
  asks.add(ask('last'), later(2000));
  const all = asks.list();
  assert.equal(all.length, 1000);
  assert.deepEqual([all[0].id, all.at(-1).text], ['n1', 'last']);
});
