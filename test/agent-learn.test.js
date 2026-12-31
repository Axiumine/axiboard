// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A question that writes a proposal (src/main/agents/learn.ts): shown before it goes, sent once, stopped on demand or
// when it takes too long, and answered to a page over IPC with a sentence when it cannot be.
const test = require('node:test');
const assert = require('node:assert/strict');
const paths = require('../testing/paths');
const { learnWorld, TOKEN } = require('./helpers/agent-learn-world');

const { registerAgentLearning } = require(paths.file('src/main/agents/learn-ipc.ts'));
const { ReasoningProblem } = require(paths.file('src/main/reasoning/problem.ts'));

const SESSION = { kind: 'session', sessionId: 's1', profileId: 'a' };
const DESCRIBE = { kind: 'questions', description: 'Reviews pull requests' };
const QUESTIONS = { questions: ['Which branch?'] };

/** An answer that comes when the test says so, or fails as the CLI does when the question is stopped. */
function held() {
  const asked = [];
  const ask = (question, signal) =>
    new Promise((resolve, reject) => {
      signal.addEventListener('abort', () => reject(new ReasoningProblem('Cancelled.')));
      asked.push({ question, signal, resolve });
    });
  return { asked, ask };
}

test('the preview shows the whole text, the account and who receives it, and nothing goes before Send', async () => {
  const world = learnWorld();
  world.messages.s1 = [{ role: 'user', text: `Deploy with ${TOKEN}` }];
  const preview = await world.learning.prepare(SESSION);
  assert.equal(world.questions.length, 0);
  assert.deepEqual([preview.cli, preview.clis, preview.account, preview.provider, preview.masked], ['claude', ['claude', 'codex', 'opencode'], 'your claude login', 'Anthropic', 1]);
  assert.ok(!preview.text.includes(TOKEN));
  assert.equal(preview.characters, preview.text.length);
  assert.equal(preview.tokens, Math.ceil(preview.text.length / 4));

  world.said({ proposals: [] });
  await world.learning.send(preview.jobId);
  const [{ question }] = world.questions;
  assert.equal(`${question.system}\n\n${question.user}`, preview.text, 'what is sent is what was shown');
  assert.deepEqual([question.cli, question.model, question.effort, question.askedFor, question.systemInFile], ['claude', 'opus', 'high', 's1', true]);
});

test('another CLI than the agent’s runs with its own model, and one that is off is refused', async () => {
  const world = learnWorld();
  const preview = await world.learning.prepare({ ...SESSION, cli: 'codex' });
  assert.equal(preview.provider, 'OpenAI');
  world.said({ proposals: [] });
  await world.learning.send(preview.jobId);
  assert.deepEqual([world.questions[0].question.model, world.questions[0].question.effort], ['', '']);

  world.enabled.delete('codex');
  await assert.rejects(world.learning.prepare({ ...SESSION, cli: 'codex' }), /This CLI is not on/);
  await assert.rejects(world.learning.prepare({ ...SESSION, cli: 'sh -c' }), /This CLI is not on/);
  world.enabled.delete('claude');
  await assert.rejects(world.learning.prepare(SESSION), /The CLI of this agent is turned off/);
});

test('what a page asks is checked: the kind and the ids', async () => {
  const world = learnWorld();
  await assert.rejects(world.learning.prepare({ kind: 'everything' }), /not a question Axiboard asks/);
  await assert.rejects(world.learning.prepare(null), /not a question/);
  for (const sessionId of [undefined, '', 7, 'x'.repeat(201)]) await assert.rejects(world.learning.prepare({ ...SESSION, sessionId }), /not an id/);
  await assert.rejects(world.learning.send({}), /not an id/);
  await assert.rejects(world.learning.send('nothing'), /This question is gone/);
});

test('a question goes once, and one without an agent to create has nothing to apply', async () => {
  const world = learnWorld();
  const { jobId } = await world.ask(DESCRIBE, QUESTIONS);
  await assert.rejects(world.learning.send(jobId), /was sent already/);
  assert.throws(() => world.learning.apply(jobId, { kind: 'change', index: 0 }), /nothing to apply/);
});

test('Cancel while the answer is awaited stops the CLI, and nothing of the answer is kept', async () => {
  const { asked, ask } = held();
  const world = learnWorld({ ask });
  const { jobId } = await world.learning.prepare(SESSION);
  const sent = world.learning.send(jobId);
  world.learning.cancel(jobId);
  assert.ok(asked[0].signal.aborted);
  await assert.rejects(sent, /^Error: Cancelled\.$/);
  await assert.rejects(world.learning.send(jobId), /This question is gone/);
  world.learning.cancel(jobId);
});

test('an answer that arrives although the question was cancelled proposes nothing', async () => {
  let answer;
  const world = learnWorld({ ask: () => new Promise((resolve) => (answer = resolve)) });
  const { jobId } = await world.learning.prepare(SESSION);
  const sent = world.learning.send(jobId);
  world.learning.cancel(jobId);
  answer(JSON.stringify({ proposals: [{ type: 'memory', text: 'Run test:unit', quote: 'npm run test:unit' }] }));
  await assert.rejects(sent, /Cancelled/);
  assert.deepEqual(world.memories.list('a'), []);
});

test('an answer that takes too long stops the question and says so', async (t) => {
  t.mock.method(AbortSignal, 'timeout', () => AbortSignal.abort());
  const world = learnWorld({
    ask: async (_question, signal) => {
      assert.ok(signal.aborted);
      throw new ReasoningProblem('Cancelled.');
    },
  });
  const { jobId } = await world.learning.prepare(SESSION);
  await assert.rejects(world.learning.send(jobId), /took too long/);
});

test('a CLI that is missing gives its own sentence, and another error is not dressed as a refusal', async () => {
  const errors = [new ReasoningProblem('Claude Code is not installed.'), new TypeError('boom')];
  const world = learnWorld({
    ask: async () => {
      throw errors.shift();
    },
  });
  const send = async () => world.learning.send((await world.learning.prepare(SESSION)).jobId);
  await assert.rejects(send(), { name: 'Error', message: 'Claude Code is not installed.' });
  await assert.rejects(send(), TypeError);
});

test('eight questions are kept: the oldest is stopped and forgotten', async () => {
  const { asked, ask } = held();
  const world = learnWorld({ ask });
  const first = await world.learning.prepare(DESCRIBE);
  const sent = world.learning.send(first.jobId);
  const others = [];
  for (let i = 0; i < 7; i++) others.push(await world.learning.prepare(DESCRIBE));
  assert.equal(asked[0].signal.aborted, false);
  await world.learning.prepare(DESCRIBE);
  assert.ok(asked[0].signal.aborted);
  await assert.rejects(sent, /Cancelled/);
  await assert.rejects(world.learning.send(first.jobId), /This question is gone/);
  const next = world.learning.send(others[0].jobId);
  asked[1].resolve(JSON.stringify(QUESTIONS));
  assert.deepEqual(await next, { kind: 'questions', questions: ['Which branch?'] });
});

test('only a whole choice is applied, and an agent is created once', async () => {
  const world = learnWorld();
  world.deps.project = () => ({ name: 'Fernwood Shop', folders: ['/nowhere/fernwood'] });
  world.deps.history = async () => '2026-01-01 Add the cart';
  const { jobId } = await world.ask({ kind: 'project', projectId: 'p1' }, { name: 'Shop', role: '', instructions: '', commands: [], memories: [] });
  for (const choice of [null, { kind: 'change', index: 1.5 }, { kind: 'create', name: 'x' }, { kind: 'create', role: 'x' }]) {
    assert.throws(() => world.learning.apply(jobId, choice), /This is not a choice\./);
  }
  assert.throws(() => world.learning.apply(jobId, { kind: 'change', index: 0 }), /not a choice for this answer/);
  assert.deepEqual(world.created, []);
  const choice = { kind: 'create', name: 'Shop', role: '', commands: 'all', memories: [0.5] };
  assert.deepEqual(world.learning.apply(jobId, choice), { profileId: 'new1' });
  assert.throws(() => world.learning.apply(jobId, choice), /This question is gone/);
});

test('over IPC each call answers with its value, and a refusal with its sentence', async () => {
  const world = learnWorld();
  const handlers = new Map();
  registerAgentLearning({ handle: (channel, run) => handlers.set(channel, run) }, world.learning);
  const call = (channel, ...args) => handlers.get(channel)({}, ...args);

  world.said({ changes: [] });
  world.memories.add('a', { text: 'one thing' });
  world.memories.add('a', { text: 'another thing' });
  const { jobId } = await call('prepare-agent-learn', { kind: 'tidy', profileId: 'a' });
  assert.deepEqual(await call('send-agent-learn', jobId), { kind: 'tidy', profileId: 'a', changes: [] });
  assert.deepEqual(await call('apply-agent-learn', jobId, { kind: 'change', index: 0 }), { error: 'This change was made already, or is not one of this answer.' });
  assert.deepEqual(await call('cancel-agent-learn', jobId), { ok: true });
  assert.deepEqual(await call('send-agent-learn', jobId), { error: 'This question is gone. Ask again.' });
  assert.deepEqual(await call('cancel-agent-learn', 4), { error: 'This is not an id.' });

  world.deps.project = () => ({ name: 'Fernwood Shop', folders: ['/nowhere/fernwood'] });
  world.deps.history = async () => 'a commit';
  world.said({ name: 'Shop', commands: [], memories: [] });
  const made = await call('prepare-agent-learn', { kind: 'project', projectId: 'p1' });
  await call('send-agent-learn', made.jobId);
  assert.deepEqual(await call('apply-agent-learn', made.jobId, { kind: 'create', name: 'Shop', role: '', commands: [], memories: [] }), { ok: true, profileId: 'new1' });
});
