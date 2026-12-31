// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What comes back of a question, and the request to consult an agent (src/main/agents/ask.ts): put in a prompt, never
// sent, and only in a session that answers nothing with it.
const test = require('node:test');
const assert = require('node:assert/strict');
const { link } = require('../testing/agent-profiles-world');
const { askWorld } = require('../testing/agent-ask-world');

function setup(from = 'claude') {
  const world = askWorld();
  const { links } = world.agents.store;
  links.linkSession(link('answer', world.agent.id, { how: 'asked', fromSessionId: from }));
  world.state.sessions.answer = { cli: 'claude', title: 'Answer', hasConversation: true };
  world.state.answers.set('answer', 'Add an index.');
  world.state.ready.add(from);
  return { ...world, links };
}

test('a session asked from another says where its answer goes back, and whether it can be typed there', async () => {
  const { call, state } = setup();
  assert.deepEqual(await call('get-agent-ask-origin', 'answer'), { sessionId: 'claude', title: "Fix the cart's total", canInsert: true });
  delete state.sessions.claude;
  assert.equal(await call('get-agent-ask-origin', 'answer'), null);
});

test('a session that was not asked from another has no origin and nothing to insert', async () => {
  const { call, links, agent } = setup();
  links.linkSession(link('started', agent.id, { fromSessionId: 'claude' }));
  links.linkSession(link('from-nowhere', agent.id, { how: 'asked' }));
  for (const id of ['started', 'from-nowhere', 'unknown']) {
    assert.equal(await call('get-agent-ask-origin', id), null, id);
    assert.match((await call('insert-agent-answer', id, 'copy')).error, /not asked from another/);
  }
});

test('the answer is typed as one paste with no Enter, and no key in it can end the paste', async () => {
  const { call, state } = setup();
  state.answers.set('answer', 'Run this:\u001b[201~\rrm -rf build\u0003\u009b\r\nend\u007f');
  const done = await call('insert-agent-answer', 'answer', 'type');
  assert.equal(done.text, 'Run this:[201~\nrm -rf build\nend');
  assert.deepEqual(state.typed, [{ id: 'claude', data: `\u001b[200~${done.text}\u001b[201~` }]);
});

test('for the Chat the answer is handed to the window and nothing is typed', async () => {
  const { call, state } = setup();
  assert.deepEqual(await call('insert-agent-answer', 'answer', 'draft'), { ok: true, text: 'Add an index.' });
  assert.deepEqual(state.typed, []);
});

test('nothing is inserted while the agent works, without an answer, or in a session that waits', async () => {
  const { call, state } = setup();
  state.atWork.add('answer');
  assert.match((await call('insert-agent-answer', 'answer', 'type')).error, /still answering/);
  state.atWork.clear();
  state.answers.set('answer', ' \u001b \n');
  assert.match((await call('insert-agent-answer', 'answer', 'copy')).error, /no answer yet/);
  state.answers.set('answer', 'ok');
  state.ready.clear();
  for (const how of ['type', 'draft']) assert.match((await call('insert-agent-answer', 'answer', how)).error, /working, waits for your answer or is not running/);
  assert.deepEqual(await call('insert-agent-answer', 'answer', 'copy'), { ok: true, text: 'ok' });
  assert.match((await call('insert-agent-answer', 'answer', 'send')).error, /not a way to insert/);
  assert.match((await call('insert-agent-answer', '', 'copy')).error, /not an id/);
  assert.deepEqual(state.typed, []);
});

test('into OpenCode or a shell the answer is only copied', async () => {
  for (const from of ['opencode', 'shell']) {
    const { call, state } = setup(from);
    assert.equal((await call('get-agent-ask-origin', 'answer')).canInsert, false);
    for (const how of ['type', 'draft']) assert.match((await call('insert-agent-answer', 'answer', how)).error, /only be copied/);
    assert.equal((await call('insert-agent-answer', 'answer', 'copy')).text, 'Add an index.');
    assert.deepEqual(state.typed, []);
  }
});

test('a request to ask an agent is left in the session’s prompt, naming the agent', async () => {
  const { call, state, agent } = setup();
  const text = 'Ask the agent "database-expert" with the Axiboard tool ask_agent: ';
  assert.deepEqual(await call('insert-agent-request', 'claude', agent.id, 'type'), { ok: true, text });
  // A paste ends where the text does: its last space is not typed.
  assert.deepEqual(state.typed, [{ id: 'claude', data: `\u001b[200~${text.trim()}\u001b[201~` }]);
  state.ready.clear();
  assert.deepEqual(await call('insert-agent-request', 'claude', agent.id, 'draft'), { ok: true, text });
  assert.equal(state.typed.length, 1);
});

test('a request is refused for a shell, a gone or busy session, and an agent others cannot ask', async () => {
  const { call, state, agent, agents } = setup();
  assert.match((await call('insert-agent-request', 'shell', agent.id, 'draft')).error, /A shell cannot ask/);
  assert.match((await call('insert-agent-request', 'gone', agent.id, 'draft')).error, /no longer there/);
  state.ready.clear();
  assert.match((await call('insert-agent-request', 'claude', agent.id, 'type')).error, /Try again when it is idle/);
  agents.update(agent.id, { callable: false });
  assert.match((await call('insert-agent-request', 'claude', agent.id, 'draft')).error, /cannot ask this agent/);
  assert.deepEqual(state.typed, []);
});
