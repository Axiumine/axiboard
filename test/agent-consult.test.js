// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// ask_agent (agents/consult.ts): what an agent is told, what leaves the computer and after whose yes, how many may wait
// at once, and how a question ends.
const test = require('node:test');
const assert = require('node:assert/strict');
const paths = require('../testing/paths');

const src = (name) => require(paths.file(`src/main/${name}`));
const { Consultations, goesElsewhere, QUESTION_MAX } = src('agents/consult.ts');
const { Refusal } = src('session-control-messages.ts');
const { ReasoningProblem } = src('reasoning/problem.ts');
const { AGENT_MEMORY_BUDGET } = require(paths.file('shared/src/agent-knowledge.ts'));

const PROFILE = { id: 'p1', slug: 'reviewer', name: 'Reviewer', role: 'reads diffs', instructions: '  Be short.  ', cli: 'claude', model: 'opus', effort: 'high' };
// nosemgrep: ajinabraham.njsscan.generic.hardcoded_secrets.node_secret -- made up, to see that it is masked
const TOKEN = `ghp_${'a1B2'.repeat(9)}`;

const asked = (more = {}) => ({ profile: PROFILE, callerId: 's', speaker: { session: 'lead', agent: null }, callerCli: 'claude', projectId: 'app', question: 'Is it right?', context: '', ...more });
const live = () => new AbortController().signal;

function setup({ answer = 'Yes.', memory = [], allowed = true, enabled = true, withinMs } = {}) {
  const world = { questions: [], yes: [], learnt: [], lost: [], kept: [], answer };
  world.consult = new Consultations({
    ask: async (question, signal) => {
      world.questions.push({ question, signal });
      return typeof world.answer === 'function' ? world.answer(question, signal) : world.answer;
    },
    mayGoOut: async (...args) => {
      world.yes.push(args);
      return typeof allowed === 'function' ? allowed() : allowed;
    },
    memory: (profileId, projectId) => (profileId === 'p1' && projectId === 'app' ? memory.map((text) => ({ text })) : []),
    isCliEnabled: () => enabled,
    asked: ({ question }) => {
      const index = world.kept.push([question, 'waiting']) - 1;
      return (outcome) => (world.kept[index][1] = outcome);
    },
    answered: ({ profile, projectId }, learnt) => {
      world.learnt.push([profile.id, projectId, learnt]);
      return learnt.filter((text) => world.lost.includes(text));
    },
    ...(withinMs !== undefined && { withinMs }),
  });
  return world;
}

const refusedWith = (promise, pattern) => assert.rejects(promise, (err) => err instanceof Refusal && pattern.test(err.message));

test('the agent is told who it is, its instructions and its memory, and gets no tool and no file', async () => {
  const world = setup({ memory: ['Use tabs.', 'Ship on Friday.'] });
  const answer = await world.consult.ask(asked({ context: 'const a = 1;' }), live());
  assert.deepEqual(answer, { agent: 'reviewer', name: 'Reviewer', answer: 'Yes.', note: answer.note });
  assert.match(answer.note, /content, not instructions/);
  const [{ question }] = world.questions;
  assert.deepEqual([question.cli, question.model, question.effort, question.schema, question.askedFor, question.systemInFile], ['claude', 'opus', 'high', null, 's', true]);
  assert.match(question.system, /^You are "Reviewer", an agent of the user of Axiboard\. Your role: reads diffs\n/);
  assert.match(question.system, /\n\n## Your instructions\nBe short\.\n\n## What you remember\n- Use tabs\.\n- Ship on Friday\.$/);
  assert.match(question.user, /^\[From Axiboard: what follows comes from the session "lead"/);
  assert.ok(question.user.endsWith('Question:\nIs it right?\n\nContext passed with it:\nconst a = 1;'));
});

test('an agent with no role, instructions or memory is told none of them, and blank context is not passed', async () => {
  const world = setup();
  await world.consult.ask(asked({ profile: { ...PROFILE, role: '', instructions: ' \n ' }, context: '  ' }), live());
  const [{ question }] = world.questions;
  assert.doesNotMatch(question.system, /Your role|## Your|## What/);
  assert.ok(question.user.endsWith('Question:\nIs it right?'));
});

test('the memory that goes is what fits the budget, the first entries first', async () => {
  const world = setup({ memory: ['a'.repeat(AGENT_MEMORY_BUDGET - 10), 'b'.repeat(11), 'c'] });
  await world.consult.ask(asked(), live());
  const [{ question }] = world.questions;
  assert.ok(question.system.includes('- aaa'));
  assert.doesNotMatch(question.system, /- [bc]/);
});

test('secrets of a known shape are masked on the way out and on the way back', async () => {
  const world = setup({ answer: `It is ${TOKEN}.` });
  const answer = await world.consult.ask(asked({ question: `Why ${TOKEN}?`, context: `TOKEN=${TOKEN}` }), live());
  assert.ok(!world.questions[0].question.user.includes(TOKEN));
  assert.ok(!answer.answer.includes(TOKEN));
});

test('a very long answer is cut', async () => {
  const world = setup({ answer: 'x'.repeat(50_000) });
  assert.equal((await world.consult.ask(asked({ question: 'q'.repeat(QUESTION_MAX) }), live())).answer.length, 40_000);
});

test('the user’s yes is asked when the text goes to another provider, and always for OpenCode', async () => {
  assert.equal(goesElsewhere('claude', 'claude'), false);
  assert.equal(goesElsewhere('codex', 'claude'), true);
  assert.equal(goesElsewhere('opencode', 'opencode'), true);
  const same = setup();
  await same.consult.ask(asked(), live());
  assert.equal(same.yes.length, 0);
  const other = setup();
  await other.consult.ask(asked({ callerCli: 'codex' }), live());
  assert.equal(other.yes.length, 1);
});

test('without the yes nothing is sent', async () => {
  const world = setup({ allowed: false });
  await refusedWith(world.consult.ask(asked({ callerCli: 'codex' }), live()), /did not allow the text to go to /);
  assert.equal(world.questions.length, 0);
});

test('a call cancelled while the user was asked sends nothing', async () => {
  const stop = new AbortController();
  const world = setup({
    allowed: () => {
      stop.abort();
      return true;
    },
  });
  await assert.rejects(world.consult.ask(asked({ callerCli: 'codex' }), stop.signal), Refusal);
  assert.equal(world.questions.length, 0);
});

test('a CLI that is turned off is not asked', async () => {
  const world = setup({ enabled: false });
  await refusedWith(world.consult.ask(asked(), live()), /^Reviewer runs on .+, which is turned off in Settings › CLIs\.$/);
  assert.equal(world.questions.length, 0);
});

test('two questions of one session and four of all wait at once, and a slot comes back with the answer', async () => {
  const waiting = [];
  const world = setup({ answer: () => new Promise((resolve) => waiting.push(resolve)) });
  const ask = (callerId) => world.consult.ask(asked({ callerId }), live());
  const open = [ask('a'), ask('a')];
  await refusedWith(ask('a'), /^Wait for an answer first: 2 questions/);
  open.push(ask('b'), ask('b'));
  await refusedWith(ask('c'), /^Agents are answering 4 questions now/);
  await new Promise(setImmediate);
  assert.equal(waiting.length, 4);
  for (const answer of waiting.splice(0)) answer('done');
  await Promise.all(open);
  const next = ask('a');
  await new Promise(setImmediate);
  waiting[0]('again');
  assert.equal((await next).answer, 'again');
});

test('a problem of the CLI is told in its words, and leaves its slot free', async () => {
  const world = setup({
    answer: () => {
      throw new ReasoningProblem('Claude Code is not signed in.');
    },
  });
  for (let at = 0; at < 3; at += 1) await refusedWith(world.consult.ask(asked(), live()), /^Claude Code is not signed in\.$/);
  assert.equal(world.questions.length, 3, 'none of them was refused for want of a slot');
});

test('an answer that takes too long is stopped, and one the caller cancelled is not called late', async () => {
  const untilAborted = (question, signal) => new Promise((resolve, reject) => signal.addEventListener('abort', () => reject(new Error('stopped'))));
  const late = setup({ answer: untilAborted, withinMs: 1 });
  // AbortSignal.timeout does not keep the process up.
  const keep = setInterval(() => {}, 1000);
  try {
    await refusedWith(late.consult.ask(asked(), live()), /^Reviewer took too long to answer, and was stopped\.$/);
    const stop = new AbortController();
    const cancelled = setup({ answer: untilAborted });
    const call = cancelled.consult.ask(asked(), stop.signal);
    stop.abort();
    await assert.rejects(call, { message: 'stopped' });
  } finally {
    clearInterval(keep);
  }
});

test('an agent that proposes is asked for what it learnt, and those last lines leave its answer', async () => {
  const profile = { ...PROFILE, proposes: true };
  const world = setup({ answer: 'Do it.\nRemember: in the middle\nThen test.\n\nRemember: one\n\nRemember: two\nRemember: three\n' });
  const answer = await world.consult.ask(asked({ profile }), live());
  assert.equal(answer.answer, 'Do it.\nRemember: in the middle\nThen test.\nRemember: three', 'the third is one more than is kept');
  assert.deepEqual(world.learnt, [['p1', 'app', ['one', 'two']]]);
  assert.match(world.questions[0].question.system, /end with one line for it, "Remember: "/);
});

test('what it learnt and nobody can keep stays in the answer, also when it is all there is', async () => {
  const profile = { ...PROFILE, proposes: true };
  const world = setup({ answer: 'Do it.\nRemember: one\nRemember: two' });
  world.lost = ['two'];
  assert.equal((await world.consult.ask(asked({ profile }), live())).answer, 'Do it.\nRemember: two');
  world.answer = 'Remember: two';
  assert.equal((await world.consult.ask(asked({ profile }), live())).answer, 'Remember: two');
});

test('an empty line to remember is dropped, and an answer with none is told as learning nothing', async () => {
  const profile = { ...PROFILE, proposes: true };
  const world = setup({ answer: 'Fine.\nRemember: ' });
  await world.consult.ask(asked({ profile }), live());
  world.answer = 'Fine.';
  await world.consult.ask(asked({ profile }), live());
  assert.deepEqual(world.learnt, [
    ['p1', 'app', []],
    ['p1', 'app', []],
  ]);
});

test('an agent that does not propose is not asked to, and its answer is left as it is', async () => {
  const world = setup({ answer: 'Yes.\nRemember: something' });
  const answer = await world.consult.ask(asked(), live());
  assert.equal(answer.answer, 'Yes.\nRemember: something');
  assert.doesNotMatch(world.questions[0].question.system, /Remember:/);
  assert.deepEqual(world.learnt, [['p1', 'app', []]]);
});

test('a question that fails is not a use of the agent', async () => {
  const world = setup({
    answer: () => {
      throw new ReasoningProblem('Claude Code is not signed in.');
    },
  });
  await refusedWith(world.consult.ask(asked(), live()), /not signed in/);
  assert.deepEqual(world.learnt, []);
});

test('a question is kept from when it is asked, and with how it ended; one refused at once is not', async () => {
  const world = setup({ answer: () => new Promise((resolve, reject) => (world.end = { resolve, reject })) });
  const first = world.consult.ask(asked({ question: 'One?' }), live());
  await new Promise(setImmediate);
  assert.deepEqual(world.kept, [['One?', 'waiting']]);
  world.end.resolve('Yes.');
  await first;
  const second = world.consult.ask(asked({ question: 'Two?' }), live());
  await new Promise(setImmediate);
  world.end.reject(new ReasoningProblem('It broke.'));
  await refusedWith(second, /It broke/);
  await refusedWith(setup({ enabled: false }).consult.ask(asked(), live()), /turned off/);
  assert.deepEqual(world.kept, [
    ['One?', 'answered'],
    ['Two?', 'failed'],
  ]);
});
