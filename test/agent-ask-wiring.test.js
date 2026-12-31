// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Ask an agent as main puts it together (src/main/app/agent-ask-wiring.ts): the sessions' rows and states, the last
// answer of a transcript, and what types into a terminal.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const paths = require('../testing/paths');
const { profilesWorld, link } = require('../testing/agent-profiles-world');

const { wireAgentAsk } = require(paths.file('src/main/app/agent-ask-wiring.ts'));

const state = (sessionId, more = {}) => ({ sessionId, type: 'cli', runtime: 'claude', busy: false, subagents: false, attention: false, exited: false, ...more });
const said = (role, text) => ({ type: role, message: { role, content: [{ type: 'text', text }] } });

function setup(t) {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'agent-ask-wiring-'));
  t.after(() => fs.rmSync(dataDir, { recursive: true, force: true }));
  const { agents } = profilesWorld();
  const agent = agents.create({ name: 'Guide' });
  const world = { rows: { from: { runtime: null }, asked: { runtime: 'claude' } }, live: [], entries: [], notReady: null, written: [], inputs: [], reads: [] };
  const handlers = new Map();
  const terminal = { pty: { write: (data) => world.written.push(data), resize: () => {} } };
  wireAgentAsk({
    ipcMain: { handle: (channel, fn) => handlers.set(channel, fn) },
    db: { DATA_DIR: dataDir, getMeta: () => null, getCachedSessionInfo: (id) => world.rows[id] ?? null, getProject: (id) => (id === 'p1' ? { id } : null) },
    agents,
    activeSessions: new Map([['from', terminal]]),
    states: () => world.live,
    delivery: { canSendNow: () => world.notReady, onUserInput: (...args) => world.inputs.push(args) },
    transcripts: {
      lastMessages: async (row, count, fold) => {
        world.reads.push(count);
        return fold(world.entries, count);
      },
    },
    writeCopy: async () => ({ path: '/tmp/copy.md' }),
  });
  const call = (channel, ...args) => handlers.get(channel)(null, ...args);
  agents.store.links.linkSession(link('asked', agent.id, { how: 'asked', fromSessionId: 'from' }));
  return { world, call, agent, dataDir };
}

const preview = (call, agent, fromSessionId) => call('preview-agent-ask', { profileId: agent.id, selection: '', fromSessionId });

test('a session is known by its transcript or while it runs; a shell has no conversation to read', async (t) => {
  const { world, call, agent } = setup(t);
  const of = async (id) => {
    const answer = await preview(call, agent, id);
    return answer.error ?? [answer.fromProvider, answer.canRead];
  };
  assert.deepEqual(await of('from'), ['Anthropic', true]);
  world.live = [state('new', { runtime: 'codex' }), state('bare', { runtime: null }), state('sh', { type: 'terminal', runtime: null })];
  assert.deepEqual(await of('new'), ['OpenAI', false]);
  assert.deepEqual(await of('bare'), ['Anthropic', false]);
  assert.deepEqual(await of('sh'), [null, false]);
  assert.match(await of('gone'), /no longer there/);
});

test('the answer is the last thing the agent said, typed into the other terminal and held there as a draft', async (t) => {
  const { world, call } = setup(t);
  world.entries = [said('user', 'Why?'), said('assistant', 'First.'), said('assistant', 'Add an index.'), said('user', 'thanks')];
  const done = await call('insert-agent-answer', 'asked', 'type');
  assert.deepEqual(done, { ok: true, text: 'Add an index.' });
  assert.deepEqual(world.written, ['\u001b[200~Add an index.\u001b[201~']);
  assert.deepEqual(world.inputs, [['from', world.written[0]]]);
});

test('there is no answer before the transcript is indexed or before the agent spoke', async (t) => {
  const { world, call } = setup(t);
  world.entries = [said('user', 'Why?')];
  assert.match((await call('insert-agent-answer', 'asked', 'copy')).error, /no answer yet/);
  delete world.rows.asked;
  assert.match((await call('insert-agent-answer', 'asked', 'copy')).error, /no answer yet/);
});

test('an agent that works, has subagents or asks is not done; one that has ended is', async (t) => {
  const { world, call } = setup(t);
  world.entries = [said('assistant', 'Done.')];
  for (const doing of [{ busy: true }, { subagents: true }, { attention: true }]) {
    world.live = [state('asked', doing)];
    assert.match((await call('insert-agent-answer', 'asked', 'copy')).error, /still answering/, JSON.stringify(doing));
  }
  for (const live of [[state('asked', { busy: true, exited: true })], [state('asked')], [state('other', { busy: true })]]) {
    world.live = live;
    assert.equal((await call('insert-agent-answer', 'asked', 'copy')).text, 'Done.');
  }
});

test('a session that is not ready is typed nothing; one with a draft takes the text into it', async (t) => {
  const { world, call } = setup(t);
  world.entries = [said('assistant', 'Done.')];
  world.notReady = 'not-ready';
  assert.match((await call('insert-agent-answer', 'asked', 'type')).error, /Try again/);
  assert.deepEqual(world.written, []);
  world.notReady = 'has-draft';
  assert.equal((await call('insert-agent-answer', 'asked', 'type')).ok, true);
  assert.equal(world.written.length, 1);
});

test('a long quote is written in the data folder, in a file of a random name', async (t) => {
  const { call, agent, dataDir } = setup(t);
  const ready = await call('prepare-agent-ask', { profileId: agent.id, question: 'Why?', selection: 'x'.repeat(7000), fromSessionId: null, projectId: 'p1', mayRead: false, readOnly: true });
  const [name] = fs.readdirSync(path.join(dataDir, 'agent-asks'));
  assert.match(name, /^[0-9a-f-]{36}\.md$/);
  assert.ok(ready.options.initialPrompt.includes(path.join(dataDir, 'agent-asks', name)));
  assert.match((await call('prepare-agent-ask', { profileId: agent.id, question: 'Why?', selection: '', fromSessionId: null, projectId: 'none', mayRead: false, readOnly: true })).error, /no such project/);
});
