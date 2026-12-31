// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What "Ask an agent" sends out (src/main/agents/ask.ts): what a window asks is checked, secrets are masked before
// anything leaves, and the agent reads a session only when the user says so.
const test = require('node:test');
const assert = require('node:assert/strict');
const { askWorld } = require('../testing/agent-ask-world');

const TOKEN = 'ghp_0123456789abcdefghij';

test('the preview shows the selection masked, who receives it and whether the session can be read', async () => {
  const { call, agent } = askWorld();
  const preview = await call('preview-agent-ask', { profileId: agent.id, selection: `export T=${TOKEN}`, fromSessionId: 'codex' });
  assert.equal(preview.masked, 1);
  assert.ok(!preview.selection.includes(TOKEN));
  assert.deepEqual([preview.provider, preview.fromProvider, preview.fromTitle, preview.canRead], ['Anthropic', 'OpenAI', 'Tidewater API', true]);
});

test('nothing is said of the provider of a shell, of OpenCode or of no session, and an empty conversation is not read', async () => {
  const { call, agent } = askWorld();
  const from = async (fromSessionId) => {
    const preview = await call('preview-agent-ask', { profileId: agent.id, selection: '', fromSessionId });
    return [preview.fromProvider, preview.canRead, preview.fromTitle];
  };
  assert.deepEqual(await from(null), [null, false, '']);
  assert.deepEqual(await from('shell'), [null, false, 'zsh']);
  assert.deepEqual(await from('opencode'), [null, true, 'lantern-infra']);
  assert.deepEqual(await from('fresh'), ['Anthropic', false, '']);
  assert.match((await call('preview-agent-ask', { profileId: agent.id, selection: '', fromSessionId: 'gone' })).error, /no longer there/);
});

test('an agent that is missing, archived or not approved is asked nothing', async () => {
  const { call, agent, agents, request } = askWorld();
  const refused = async (profileId, message) => {
    for (const channel of ['preview-agent-ask', 'prepare-agent-ask']) assert.match((await call(channel, request({ profileId }))).error, message);
  };
  await refused('none', /no such agent/);
  await refused(5, /not an id/);
  agents.store.save({ ...agents.store.get(agent.id), approved: false });
  await refused(agent.id, /Approve this agent/);
  agents.approve(agent.id);
  agents.setStatus(agent.id, 'archived');
  await refused(agent.id, /archived/);
});

test('a request with a wrong field is refused before anything is written', async () => {
  const { call, request, state } = askWorld();
  const wrong = [
    [{ question: '  \u001b \r\n ' }, /Write your question/],
    [{ question: 7 }, /The question must be text/],
    [{ question: 'x'.repeat(8001) }, /longer than 8000/],
    [{ selection: null }, /The selected text must be text/],
    [{ selection: 'x'.repeat(200_001) }, /longer than 200000/],
    [{ fromSessionId: '' }, /not an id/],
    [{ fromSessionId: 'x'.repeat(201) }, /not an id/],
    [{ fromSessionId: 'gone' }, /no longer there/],
    [{ projectId: 'other' }, /no such project/],
    [{ projectId: 4 }, /not an id/],
    [{ actionId: {} }, /not an id/],
    [{ mayRead: 'yes' }, /yes or no/],
    [{ readOnly: undefined }, /yes or no/],
    [{ fromSessionId: 'shell', mayRead: true }, /no conversation/],
    [{ fromSessionId: 'fresh', mayRead: true }, /no conversation/],
    [{ mayRead: true }, /no conversation/],
  ];
  for (const [more, message] of wrong) assert.match((await call('prepare-agent-ask', request({ selection: 'x'.repeat(7000), ...more }))).error, message, JSON.stringify(more).slice(0, 80));
  assert.deepEqual([state.written, state.copies], [[], []]);
});

test('a question starts the agent’s session with its CLI, asked and read-only, and no other session to read', async () => {
  const { call, request, agent, state } = askWorld();
  const ready = await call('prepare-agent-ask', request({ actionId: 'a1', projectId: null }));
  assert.deepEqual(ready.options, { agentProfileId: agent.id, agentHow: 'asked', runtime: 'claude', initialPrompt: 'Question: Why is it slow?', agentReadOnly: true });
  assert.deepEqual([ready.masked, ready.provider, ready.fileUsed], [0, 'Anthropic', false]);
  assert.deepEqual(state.copies, []);
  assert.equal((await call('prepare-agent-ask', request({ readOnly: false }))).options.agentReadOnly, false);
});

test('secrets in the question and in the quote never reach the first message', async () => {
  const { call, request } = askWorld();
  const ready = await call('prepare-agent-ask', request({ question: `Is ${TOKEN} valid?`, selection: 'password=hunter2secret' }));
  assert.equal(ready.masked, 2);
  assert.ok(!ready.options.initialPrompt.includes(TOKEN));
  assert.ok(!ready.options.initialPrompt.includes('hunter2secret'));
  assert.match(ready.options.initialPrompt, /----- BEGIN QUOTE (\w+) -----\n\npassword=\*\*\*\n\n----- END QUOTE \1 -----/);
});

test('a long quote goes masked into a private file, not on the command line', async () => {
  const { call, request, state } = askWorld();
  const ready = await call('prepare-agent-ask', request({ selection: `${'line\n'.repeat(1500)}${TOKEN}` }));
  assert.equal(ready.fileUsed, true);
  assert.equal(state.written.length, 1);
  assert.ok(!state.written[0].text.includes(TOKEN));
  assert.ok(ready.options.initialPrompt.includes(`/tmp/asks/${state.written[0].id}.md`));
  assert.ok(ready.options.initialPrompt.length < 1000);
});

test('without the yes to reading, the agent knows of which session it is but gets no way to it', async () => {
  const { call, request, state } = askWorld();
  const { options } = await call('prepare-agent-ask', request({ fromSessionId: 'claude' }));
  assert.equal(options.agentFromSessionId, 'claude');
  assert.equal('continueFrom' in options, false);
  assert.match(options.initialPrompt, /asked from a session titled 'Fix the cart s total', which you cannot read/);
  assert.deepEqual(state.copies, []);
  const quoting = await call('prepare-agent-ask', request({ fromSessionId: 'claude', selection: 'the text' }));
  assert.doesNotMatch(quoting.options.initialPrompt, /cannot read/);
});

test('with the yes to reading, the agent reads that one session, with a copy to fall back on', async () => {
  const { call, request, state } = askWorld();
  const { options } = await call('prepare-agent-ask', request({ fromSessionId: 'claude', mayRead: true }));
  assert.deepEqual([options.continueFrom, options.agentFromSessionId], ['claude', 'claude']);
  assert.match(options.initialPrompt, /session id claude/);
  assert.match(options.initialPrompt, /\/tmp\/copy\.md/);
  assert.deepEqual(state.copies, ['claude']);
  state.copy = { error: 'The conversation is empty.' };
  assert.deepEqual(await call('prepare-agent-ask', request({ fromSessionId: 'claude', mayRead: true })), { error: 'The conversation is empty.' });
});
