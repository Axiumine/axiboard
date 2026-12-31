// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// update_agent (agents/agent-update-tool.ts): nothing is made or changed without the user's yes, at the computer or on a
// paired phone, to all of it, over the real store and the real questions to the user.
const test = require('node:test');
const assert = require('node:assert/strict');
const paths = require('../testing/paths');
const { createAgentWorld } = require('./helpers/agent-tools-rig');

const src = (name) => require(paths.file(`src/main/${name}`));
const { AgentUpdates } = src('agents/agent-update-tool.ts');
const { Confirmations } = src('manage/confirmations.ts');
const { Refusal } = src('session-control-messages.ts');

function setup({ limit = null, agentOf = null, cases = [], answer = true, gone = null, during } = {}) {
  const world = createAgentWorld();
  const proposed = [];
  world.agents.trials = { overview: () => ({ cases }), propose: (...args) => proposed.push(args) };
  const questions = [];
  const confirmations = new Confirmations({
    changed: (open) => {
      for (const question of open) {
        if (questions.some(({ id }) => id === question.id)) continue;
        questions.push(question);
        queueMicrotask(() => {
          during?.(world);
          if (answer !== null) confirmations.answer(question.id, answer);
        });
      }
    },
  });
  const updates = new AgentUpdates({
    agents: () => world.agents,
    confirmations: () => confirmations,
    nameOf: () => 'dev-1',
    agentOf: () => agentOf?.(world) ?? null,
    limitOf: () => limit,
    gone: () => gone,
  });
  const call = (args, signal = new AbortController().signal) => updates.call('s', args, signal);
  return { ...world, updates, confirmations, questions, proposed, call };
}

const detailsOf = (question) => Object.fromEntries(question.details.map(({ label, value }) => [label, value]));
const refusedWith = (promise, pattern) => assert.rejects(promise, (err) => err instanceof Refusal && pattern.test(err.message));
const all = (world) => world.agents.store.list();

test('a paired phone hears of the question, all of it, and its yes is one', async () => {
  const world = setup({ answer: null });
  const made = world.call({ name: 'Scout', instructions: 'Read first.' });
  const [question] = world.confirmations.forPhones();
  assert.equal(detailsOf(question).Instructions, 'Read first.');
  assert.deepEqual([all(world), world.confirmations.answerFromPhone(question.id, true)], [[], true]);
  assert.equal((await made).agent, 'scout');
});

test('a new agent is shown in full, made after the yes, and gets no more tools than the session that makes it', async () => {
  const world = setup({ limit: ['read', 'plan'] });
  const made = await world.call({ name: 'Scout', role: 'looks around', instructions: 'Read first.' });
  assert.deepEqual(made, { agent: 'scout', name: 'Scout', revision: 1, created: true });
  const [question] = world.questions;
  assert.deepEqual([question.title, question.tool, question.from, question.sessionId], ['Create the agent "Scout"', 'update_agent', '"dev-1"', 's']);
  const details = detailsOf(question);
  assert.deepEqual([details.Name, details['What it is for'], details.Instructions], ['"Scout"', '"looks around"', 'Read first.']);
  assert.match(details.Also, /Axiboard tools: Read, Plan and todos\./);
  const [agent] = all(world);
  assert.deepEqual([agent.origin, agent.approved, agent.toolGroups], ['session', true, ['read', 'plan']]);
});

test('what the new agent may use is said for all, none and nothing written', async () => {
  const every = setup();
  await every.call({ name: 'A' });
  assert.match(detailsOf(every.questions[0]).Also, /Axiboard tools: all\./);
  assert.equal(detailsOf(every.questions[0]).Instructions, '(none)');
  const none = setup({ limit: [] });
  await none.call({ name: 'B', instructions: '' });
  assert.match(detailsOf(none.questions[0]).Also, /Axiboard tools: none\./);
});

test('a new agent needs a name, and a draft that is not valid is refused before anyone is asked', async () => {
  const world = setup();
  await refusedWith(world.call({ role: 'r' }), /^A new agent needs "name"\.$/);
  await refusedWith(world.call({ agent: '', role: 'r' }), /needs "name"/);
  await refusedWith(world.call({ name: 'a\nb' }), /single line\.$/);
  assert.equal(world.questions.length, 0);
});

test('a question answered with no, or closed with no answer, does nothing', async () => {
  const refused = setup({ answer: false });
  await refusedWith(refused.call({ name: 'Scout' }), /^The user said no, so nothing was done\.$/);
  const closed = setup({ answer: null });
  const call = closed.call({ name: 'Scout' });
  closed.confirmations.closeAll();
  await refusedWith(call, /closed without an answer/);
  assert.equal(all(refused).length + all(closed).length, 0);
});

test('a call cancelled, or a question nobody answers in time, does nothing', async (t) => {
  const cancelled = setup({ answer: null });
  const stop = new AbortController();
  const call = cancelled.call({ name: 'Scout' }, stop.signal);
  stop.abort();
  await refusedWith(call, /call was cancelled/);
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const late = setup({ answer: null });
  const waiting = late.call({ name: 'Scout' });
  t.mock.timers.tick(10 * 60_000);
  await refusedWith(waiting, /did not say yes in time/);
  assert.equal(all(cancelled).length + all(late).length, 0);
});

test('a session has one question open at a time', async () => {
  const world = setup({ answer: null });
  const first = world.call({ name: 'One' });
  await refusedWith(world.call({ name: 'Two' }), /already waits for the user/);
  world.confirmations.answer(world.questions[0].id, false);
  await refusedWith(first, /said no/);
  assert.equal(world.questions.length, 1);
});

test('a session that lost the tools while the user read gets nothing done on the yes', async () => {
  const world = setup({ gone: "Axiboard's tools are turned off for this folder." });
  await refusedWith(world.call({ name: 'Scout' }), /turned off/);
  assert.equal(all(world).length, 0);
});

test('a change shows old and new of what differs, says what stays, and names the session’s own agent', async () => {
  const world = setup({ agentOf: (w) => w.agents.store.list()[0].id });
  const before = world.add({ name: 'Scout', role: 'old role', instructions: 'one\ntwo', permissions: {} });
  const done = await world.call({ agent: 'scout', name: 'Explorer', role: 'old role', instructions: 'one\nthree' });
  assert.deepEqual(done, { agent: 'explorer', name: 'Explorer', revision: 2, created: false });
  const [question] = world.questions;
  assert.equal(question.title, 'Change the agent "Scout", the agent of this session');
  const details = detailsOf(question);
  assert.deepEqual(Object.keys(details), ['Name', 'Instructions (- taken out, + added)', 'Stays']);
  assert.equal(details.Name, '"Scout" becomes "Explorer"');
  assert.equal(details['Instructions (- taken out, + added)'], '  one\n- two\n+ three');
  const [after] = all(world);
  assert.deepEqual([after.id, after.role, after.instructions, after.permissions], [before.id, 'old role', 'one\nthree', before.permissions]);
});

test('the role alone can change, of another agent', async () => {
  const world = setup();
  world.add({ name: 'Scout' });
  await world.call({ agent: 'scout', role: 'new role' });
  assert.equal(world.questions[0].title, 'Change the agent "Scout"');
  assert.equal(detailsOf(world.questions[0])['What it is for'], '"" becomes "new role"');
});

test('an agent that is not there, or a change of nothing, is refused before anyone is asked', async () => {
  const world = setup();
  world.add({ name: 'Scout', role: 'r', instructions: 'i' });
  await refusedWith(world.call({ agent: 'none', role: 'x' }), /^There is no agent "none"\./);
  await refusedWith(world.call({ agent: 'scout' }), /^Nothing to change/);
  await refusedWith(world.call({ agent: 'scout', name: 'Scout', role: 'r', instructions: 'i' }), /^Nothing to change/);
  assert.equal(world.questions.length, 0);
});

for (const [what, during] of [
  ['changed', (world) => world.agents.update(world.agents.store.list()[0].id, { instructions: 'written meanwhile' })],
  ['deleted', (world) => world.agents.remove(world.agents.store.list()[0].id)],
]) {
  test(`an agent ${what} while the user read is left as it is`, async () => {
    const world = setup({ during });
    world.add({ name: 'Scout', instructions: 'i' });
    await refusedWith(world.call({ agent: 'scout', instructions: 'from the session' }), /changed after the user was asked/);
    assert.ok(all(world).every(({ instructions }) => instructions !== 'from the session'));
  });
}

test('with trial cases the new instructions wait as a proposal, and the user is told before the yes', async () => {
  const world = setup({ cases: [{ id: 'c' }] });
  const before = world.add({ name: 'Scout', instructions: 'old' });
  const done = await world.call({ agent: 'scout', instructions: 'new' });
  assert.match(done.instructions, /wait as a proposal/);
  assert.equal(done.agent, 'scout');
  assert.match(detailsOf(world.questions[0])['The instructions wait'], /not used until you accept them/);
  assert.deepEqual(world.proposed, [[before.id, 'new', { by: 'session', sourceSessionId: 's' }]]);
  assert.equal(all(world)[0].instructions, 'old');
});

test('with trial cases a new name or role changes at once, and the instructions still wait', async () => {
  for (const [change, key, value] of [
    [{ name: 'Explorer' }, 'name', 'Explorer'],
    [{ role: 'looks' }, 'role', 'looks'],
  ]) {
    const world = setup({ cases: [{ id: 'c' }] });
    world.add({ name: 'Scout', instructions: 'old' });
    await world.call({ agent: 'scout', instructions: 'new', ...change });
    const [agent] = all(world);
    assert.deepEqual([agent[key], agent.instructions, world.proposed.length], [value, 'old', 1]);
  }
});

test('the same instructions, or none given, make no proposal even with trial cases', async () => {
  const world = setup({ cases: [{ id: 'c' }] });
  world.add({ name: 'Scout', instructions: 'old' });
  await world.call({ agent: 'scout', role: 'r', instructions: 'old' });
  assert.equal(world.proposed.length, 0);
  assert.equal(detailsOf(world.questions[0])['The instructions wait'], undefined);
});
