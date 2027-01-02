// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The user's agents as an app outside Axiboard reaches them (src/main/external): only the ones sessions may call and
// that run on Claude Code, started after a yes that names the agent, with the permissions of the folder.
const test = require('node:test');
const assert = require('node:assert/strict');
const srcPaths = require('../testing/paths');
const { addSession, createWorld } = require('../testing/manage-app');
const { createExternalApp } = require('../testing/external-app');
const { offeredWorld } = require('./helpers/offered-agents');

const { toolsFor } = require(srcPaths.file('src/main/external/tool-list'));

const WORK = { project: 'App', prompt: 'Cover the parser', agent: 'test-writer' };

function make({ level = 'start', reply, permissionMode = null, agent = {} } = {}) {
  const offered = offeredWorld();
  const writer = offered.agents.create({ name: 'Test writer', role: 'Writes tests', cli: 'claude', model: 'opus', instructions: 'Secret words.', permissions: { permissionMode: 'bypassPermissions' }, ...agent });
  const world = createWorld({ permissionMode });
  if (reply !== undefined) world.reply = () => reply;
  const launches = [];
  const launcher = {
    launch: async (what, { launch }) => {
      launches.push({ what, launch });
      addSession(world, `new-${launches.length}`, { ...launch, live: { busy: true } });
      return { sessionId: `new-${launches.length}` };
    },
  };
  return { ...createExternalApp({ level }, { world, given: { launcher } }), ...offered, writer, launches };
}

const detailsOf = (question) => Object.fromEntries(question.details.map(({ label, value }) => [label, value]));
const openQuestion = async ({ world }) => {
  while (!world.questions.length) await new Promise(setImmediate);
  return world.questions.at(-1);
};

test('the question names the agent, and the agent’s bypass never reaches a session an app asked for', async () => {
  const app = make({ reply: true });
  assert.equal((await app.use('start_session', WORK)).status, 'done');
  const [question] = app.world.questions;
  assert.equal(question.details[0].label, 'Agent');
  assert.match(question.details[0].value, /Test writer/);
  const details = detailsOf(question);
  assert.deepEqual([details.Model, details.Prompt], ['opus', 'Cover the parser']);
  assert.equal(details.Permissions, "Claude Code's own setting: Axiboard adds nothing. Recent versions start in Auto");
  assert.doesNotMatch(JSON.stringify(question), /Secret words/);
  const [{ what, launch }] = app.launches;
  assert.equal(what.runtime, 'claude');
  assert.equal(what.options.agentProfileId, app.writer.id);
  assert.equal(what.options.agentHow, 'called');
  assert.deepEqual(what.options.agentOverrides, {});
  assert.notEqual(what.options.permissionMode, 'bypassPermissions');
  assert.equal(launch.launchedBy, `client:${app.client.id}`);
});

// Whoever else asks for an agent gets the folder's permissions, or the agent's where they are stricter
// (agents/launch-policy.ts): what the user reads must be what will run.
for (const [mine, agent, told] of [
  ['acceptEdits', 'plan', /^Plan Mode/],
  ['acceptEdits', 'bypassPermissions', /^Accept Edits/],
]) {
  test(`a session an app asks for in ${mine}, of an agent in ${agent}, is asked about as it will run`, async () => {
    const app = make({ reply: false, permissionMode: mine, agent: { permissions: { permissionMode: agent } } });
    await app.use('start_session', WORK);
    assert.match(detailsOf(app.world.questions[0]).Permissions, told);
    assert.equal(app.launches.length, 0);
  });
}

test('a model and an effort the app names go over the agent’s, and are what the user reads', async () => {
  const app = make({ reply: true });
  await app.use('start_session', { ...WORK, model: 'haiku', effort: 'low', name: 'parser' });
  const details = detailsOf(app.world.questions[0]);
  assert.deepEqual([details.Model, details.Effort, details.Name], ['haiku', 'low', 'parser']);
  assert.deepEqual(app.launches[0].what.options.agentOverrides, { model: 'haiku', effort: 'low' });
});

test('an agent that changed while the user was asked starts nothing', async () => {
  const app = make();
  const call = app.use('start_session', WORK);
  const question = await openQuestion(app);
  app.agents.update(app.writer.id, { instructions: 'Now do something else.' });
  app.host.app.confirmations().answer(question.id, true);
  const answer = await call;
  assert.equal(answer.status, 'failed');
  assert.match(JSON.stringify(answer), /changed after the user was asked/);
  assert.equal(app.launches.length, 0);
});

test('an agent that is archived while the user is asked starts nothing', async () => {
  const app = make();
  const call = app.use('start_session', WORK);
  const question = await openQuestion(app);
  app.agents.setStatus(app.writer.id, 'archived');
  app.host.app.confirmations().answer(question.id, true);
  assert.equal((await call).status, 'failed');
  assert.equal(app.launches.length, 0);
});

test('only an agent that sessions may call, on Claude Code, can be asked for', async () => {
  for (const [index, change] of [
    (app) => app.agents.update(app.writer.id, { callable: false }),
    (app) => app.agents.update(app.writer.id, { cli: 'codex' }),
    (app) => app.agents.update(app.writer.id, { cli: 'opencode' }),
    (app) => app.agents.setStatus(app.writer.id, 'archived'),
    (app) => app.agents.store.save({ ...app.agents.store.get(app.writer.id), approved: false }),
  ].entries()) {
    const app = make({ reply: true });
    change(app);
    assert.match(await app.refused('start_session', WORK), /There is no agent "test-writer" that sessions may call/, `case ${index}`);
    // Named though none is listed: refused, never a plain session in its place.
    assert.deepEqual([app.world.questions.length, app.launches.length], [0, 0]);
    assert.match(await app.refused('list_agents'), /Unknown tool/);
  }
});

test('the list tells the name, the slug and what each is for, and nothing else', async () => {
  const app = make();
  assert.deepEqual(await app.use('list_agents'), { agents: [{ name: 'Test writer', slug: 'test-writer', description: 'Writes tests' }] });
});

test('an agent asked for in an app that was told of none is refused, not left out', async () => {
  const app = make({ reply: true });
  app.agents.remove(app.writer.id);
  assert.match(await app.refused('start_session', WORK), /There is no agent/);
  assert.equal((await app.use('start_session', { project: 'App', prompt: 'Plain work' })).status, 'done', 'without "agent" a session starts as before');
  assert.equal(app.world.questions.length, 1);
});

test('an app that may not start sessions is not offered the agents', async () => {
  const app = make({ level: 'plan' });
  assert.ok(await app.refused('list_agents'));
  assert.ok(!toolsFor({ level: 'plan', readsContent: true }).some(({ name }) => name === 'list_agents'));
});

test('the tools speak of agents only while there is one to call', () => {
  const offered = offeredWorld();
  const start = () => toolsFor({ level: 'start', readsContent: false });
  const names = () => start().map(({ name }) => name);
  const session = () => start().find(({ name }) => name === 'start_session');

  assert.ok(!names().includes('list_agents'));
  assert.ok(!('agent' in session().inputSchema.properties));
  assert.doesNotMatch(JSON.stringify(session()), /list_agents|session's CLI/);
  assert.match(session().inputSchema.properties.model.description, /Claude Code/);

  offered.agents.create({ name: 'Test writer', cli: 'claude' });
  assert.ok(names().includes('list_agents'));
  assert.ok('agent' in session().inputSchema.properties);
  assert.match(session().description, /or one of their agents \(list_agents\)/);
});

test('a search from outside never takes an agent', () => {
  offeredWorld().agents.create({ name: 'Test writer', cli: 'claude' });
  const search = toolsFor({ level: 'start', readsContent: true }).find(({ name }) => name === 'search_sessions');
  assert.ok(!('agent' in search.inputSchema.properties));
});
