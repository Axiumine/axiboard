// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The cases, the proposals and the decisions of the trials, and what is refused (src/main/agents/trials/service.ts).
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { trialsWorld, commit, git, repository, write } = require('./helpers/agent-trials-world');

const overviewOf = (world) => world.trials.overview(world.agent.id);
const save = (world, more) => world.trials.save(world.agent.id, world.draft(more));
const next = (world, instructions = 'Version two.') => world.agents.update(world.agent.id, { instructions });

async function ran(more) {
  const world = await trialsWorld();
  await save(world, more);
  return world;
}

async function run(world) {
  world.trials.start(world.agent.id);
  await world.settled();
  return overviewOf(world).run;
}

test('a case keeps the full id of its commit, and a change of it keeps its id and its place', async () => {
  const world = await trialsWorld();
  const head = await git(['rev-parse', 'HEAD'], world.folder);
  await save(world, { commit: 'main' });
  const [one] = overviewOf(world).cases;
  assert.equal(one.commit, head);
  assert.equal(one.profileId, world.agent.id);
  await save(world, { id: one.id, name: 'Renamed' });
  assert.deepEqual(
    overviewOf(world).cases.map((each) => [each.id, each.name, each.createdAt]),
    [[one.id, 'Renamed', one.createdAt]],
  );
});

test('a case is refused for an agent, a folder, a commit or a case that is not there', async () => {
  const world = await trialsWorld();
  await assert.rejects(world.trials.save('nobody', world.draft()), /no such agent/);
  await assert.rejects(save(world, { folder: path.join(world.home, 'elsewhere') }), /not one of the project’s/);
  await assert.rejects(save(world, { projectId: 'p2' }), /not one of the project’s/);
  await assert.rejects(save(world, { commit: 'nowhere' }), /no commit “nowhere”/);
  await assert.rejects(save(world, { id: 'none' }), /no such case/);
  assert.deepEqual(overviewOf(world).cases, []);
});

test('the case of another agent is not changed through this one', async () => {
  const world = await ran();
  const other = world.agents.create({ name: 'Other' });
  const [one] = overviewOf(world).cases;
  await assert.rejects(world.trials.save(other.id, world.draft({ id: one.id, name: 'Taken' })), /no such case/);
  assert.equal(overviewOf(world).cases[0].name, 'Total');
});

test('saves sent at once do not pass the five cases an agent may have', async () => {
  const world = await trialsWorld();
  for (let i = 0; i < 4; i += 1) await save(world);
  const results = await Promise.allSettled([save(world), save(world), save(world)]);
  assert.equal(results.filter((one) => one.status === 'fulfilled').length, 1);
  assert.match(results.find((one) => one.status === 'rejected').reason.message, /at most 5 cases/);
  assert.equal(overviewOf(world).cases.length, 5);
});

test('a case removed while its change was being saved does not come back', async () => {
  const world = await ran();
  const [one] = overviewOf(world).cases;
  const saving = save(world, { id: one.id });
  world.trials.remove(one.id);
  await assert.rejects(saving, /no such case/);
  assert.deepEqual(overviewOf(world).cases, []);
});

test('removing a case tells the windows, and removing none does nothing', async () => {
  const world = await ran();
  const [one] = overviewOf(world).cases;
  world.events.length = 0;
  world.trials.remove('none');
  assert.deepEqual(world.events, []);
  world.trials.remove(one.id);
  assert.deepEqual(world.events, [['agent-profiles-changed', world.agent.id]]);
});

test('a case drafted from turned down work starts where that work started, with the check of the folder', async () => {
  const world = await trialsWorld();
  write(world.folder, { 'package.json': '{"scripts":{"test":"node --test"}}' });
  const base = await commit(world.folder, {});
  await git(['update-ref', 'refs/remotes/origin/main', base], world.folder);
  await git(['checkout', '-q', '-b', 'work'], world.folder);
  const first = await commit(world.folder, { 'a.js': '1\n' });
  const tip = await commit(world.folder, { 'a.js': '2\n' });
  const request = { projectId: 'p1', folder: world.folder, head: tip, title: 't'.repeat(100) };

  const single = await world.trials.draft(request);
  assert.equal(single.commit, first);
  assert.equal(single.name, 't'.repeat(80));
  assert.equal(single.request, 't'.repeat(100));
  assert.deepEqual(
    single.expectations.map((one) => [one.kind, one.minutes]),
    [['command', 10]],
  );
  assert.match(single.expectations[0].command, /test/);
  assert.equal((await world.trials.draft({ ...request, base: 'main' })).commit, base);
  assert.deepEqual(overviewOf(world).cases, []);
});

test('a folder with no check is drafted with a reviewer’s judgement, and only the project’s folders are read', async () => {
  const world = await trialsWorld();
  const tip = await commit(world.folder, { 'a.js': '1\n' });
  const drafted = await world.trials.draft({ projectId: 'p1', folder: world.folder, head: tip, title: 'Add a' });
  assert.deepEqual(drafted.expectations, [{ kind: 'review', criteria: 'The work does what was asked: Add a', reviewerId: '' }]);
  const outside = await repository(path.join(world.home, 'lantern-infra'));
  await assert.rejects(world.trials.draft({ projectId: 'p1', folder: outside, head: 'HEAD', title: 'x' }), /not one of the project’s/);
  assert.deepEqual(world.trials.folders('p1'), [world.folder]);
});

test('a proposal waits until it is accepted or discarded, and is one for each agent', async () => {
  const world = await trialsWorld();
  const { id } = world.agent;
  world.trials.propose(id, 'First.');
  world.trials.propose(id, 'Second.', { by: 'session', sourceSessionId: 's1' });
  const { proposal } = overviewOf(world);
  assert.deepEqual([proposal.instructions, proposal.by, proposal.sourceSessionId], ['Second.', 'session', 's1']);
  assert.equal(world.agents.store.get(id).instructions, 'Version one.');
  world.trials.decideProposal(id, false);
  assert.equal(world.agents.store.get(id).instructions, 'Version one.');
  assert.equal(overviewOf(world).proposal, null);
  world.trials.propose(id, 'Third.');
  world.trials.decideProposal(id, true);
  assert.equal(world.agents.store.get(id).instructions, 'Third.');
  assert.throws(() => world.trials.decideProposal(id, true), /No change of the instructions waits/);
});

test('what is not a new text of instructions is not proposed', async () => {
  const world = await trialsWorld();
  for (const text of [undefined, 4, 'x'.repeat(1_000_001)]) assert.throws(() => world.trials.propose(world.agent.id, text), /not a text of instructions/);
  assert.throws(() => world.trials.propose(world.agent.id, 'Version one.'), /in use already/);
  assert.throws(() => world.trials.propose('nobody', 'x'), /no such agent/);
});

test('the plan says the sessions, the questions, their CLIs and the commands before anything starts', async () => {
  const world = await trialsWorld();
  const judge = world.agents.create({ name: 'Judge', cli: 'codex' });
  await save(world, {
    expectations: [
      { kind: 'command', command: 'npm test' },
      { kind: 'review', criteria: 'a', reviewerId: judge.id },
      { kind: 'review', criteria: 'b' },
    ],
  });
  await save(world, { expectations: [{ kind: 'command', command: 'npm test' }] });
  next(world);
  assert.deepEqual(world.trials.plan(world.agent.id), { cli: 'claude', model: '', sessions: 4, questions: 4, judges: ['codex', 'claude'], commands: ['npm test'], labels: ['version 1', 'version 2'] });
  assert.equal(world.runs.length, 0);
});

test('a run needs a case, two versions, an agent that may start and a case still inside its project', async () => {
  const world = await trialsWorld();
  const { id } = world.agent;
  assert.throws(() => world.trials.plan(id), /Write a case first/);
  await save(world);
  assert.throws(() => world.trials.start(id), /one version only/);
  next(world);
  world.folders.set('p1', []);
  assert.throws(() => world.trials.start(id), /not one of the project’s/);
  world.folders.set('p1', [world.folder]);
  world.disabled.add('claude');
  assert.throws(() => world.trials.start(id), /turned off/);
  world.disabled.clear();
  world.agents.store.save({ ...world.agents.store.get(id), approved: false });
  assert.throws(() => world.trials.start(id), /Approve this agent/);
  world.agents.setStatus(id, 'archived');
  assert.throws(() => world.trials.start(id), /archived/);
  assert.equal(world.runs.length, 0);
});

test('a run does not start a reviewer that is not approved, is archived or has its CLI turned off', async () => {
  const world = await trialsWorld();
  const judge = world.agents.create({ name: 'Judge', cli: 'codex' });
  await save(world, { expectations: [{ kind: 'review', criteria: 'a', reviewerId: judge.id }] });
  next(world);
  world.disabled.add('codex');
  assert.throws(() => world.trials.start(world.agent.id), /turned off/);
  world.disabled.clear();
  world.agents.store.save({ ...world.agents.store.get(judge.id), approved: false });
  assert.throws(() => world.trials.start(world.agent.id), /Approve this agent/);
  world.agents.remove(judge.id);
  assert.throws(() => world.trials.start(world.agent.id), /no such agent/);
  assert.equal(world.runs.length, 0);
});

test('adopting a run of a proposal puts it in use, once', async () => {
  const world = await ran();
  const { id } = world.agent;
  world.trials.propose(id, 'Better.');
  const tried = await run(world);
  assert.deepEqual([tried.against, tried.labels], ['proposal', ['version 1', 'the proposal']]);
  assert.equal(world.agents.store.get(id).instructions, 'Version one.');
  world.trials.decide(id, true);
  assert.equal(world.agents.store.get(id).instructions, 'Better.');
  assert.equal(overviewOf(world).run.decided, 'adopted');
  assert.equal(overviewOf(world).run.results.length, 2);
  assert.throws(() => world.trials.decide(id, false), /No result waits/);
});

test('discarding brings back the version before, and adopting keeps today’s', async () => {
  const world = await ran();
  next(world);
  await run(world);
  world.trials.decide(world.agent.id, false);
  const restored = world.agents.store.get(world.agent.id);
  assert.deepEqual([restored.instructions, restored.revision], ['Version one.', 3]);
  assert.equal(overviewOf(world).run.decided, 'discarded');
  await run(world);
  world.trials.decide(world.agent.id, true);
  assert.equal(world.agents.store.get(world.agent.id).revision, 3);
});

test('a decision is refused once the instructions or the proposal changed, or before the run ended', async () => {
  const world = await ran();
  const { id } = world.agent;
  assert.throws(() => world.trials.decide(id, true), /No result waits/);
  world.trials.propose(id, 'A.');
  await run(world);
  world.trials.propose(id, 'B.');
  assert.throws(() => world.trials.decide(id, true), /changed since this run/);
  world.trials.decideProposal(id, false);
  assert.throws(() => world.trials.decide(id, true), /changed since this run/);
  next(world);
  await run(world);
  next(world, 'Version three.');
  assert.throws(() => world.trials.decide(id, false), /changed since this run/);
  assert.equal(world.agents.store.get(id).instructions, 'Version three.');
  world.on.session = () => {
    throw new Error('no CLI');
  };
  assert.equal((await run(world)).state, 'failed');
  assert.throws(() => world.trials.decide(id, true), /No result waits/);
});
