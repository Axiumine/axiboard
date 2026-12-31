// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A session of an agent, by voice (src/main/voice): which sentences name one, which agents are heard, and what starts at
// once or only after a yes.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const srcPaths = require('../testing/paths');
const { addSession } = require('../testing/manage-app');
const { offeredWorld } = require('../testing/offered-agents');
const { settled } = require('../testing/voice-app');
const { GIRASOLE, talkingTo } = require('../testing/voice-immediate');

const { read } = require(srcPaths.file('src/main/voice/grammar'));
const { agentsCalled } = require(srcPaths.file('src/main/voice/agent-names'));

/** The agents of the user: `names`, each a text or the fields of one. */
function agents(...names) {
  const offered = offeredWorld();
  const made = names.map((given) => offered.agents.create(typeof given === 'string' ? { name: given, cli: 'claude' } : { cli: 'claude', ...given }));
  return { ...offered, made };
}
const clock = (t) => t.mock.timers.enable({ apis: ['Date', 'setTimeout', 'setInterval'], now: 1_000_000 });
const detailsOf = (question) => Object.fromEntries(question.details.map(({ label, value }) => [label, value]));
const said = (app) => [app.turn().state, app.turn().outcome];
const titleOf = (app) => app.turn().card?.title;
const rowsOf = (app) => app.turn().card?.rows ?? [];
const lineOf = ({ text, name }) => `${text} ${name}`;
const launched = (app) => app.launches.map(({ spec }) => [spec.projectPath, spec.runtime, spec.options.agentProfileId, 'initialPrompt' in spec]);
/** The one question that waits, once it is open. */
async function question(app) {
  await settled();
  const [open] = app.confirmations.list();
  assert.ok(open, 'no question');
  return open;
}

test('a new session with an agent starts at once on the agent’s CLI, in the project in front', async () => {
  const {
    made: [writer],
  } = agents({ name: 'Test writer', cli: 'codex' });
  const app = talkingTo();
  await app.say('Apri una nuova sessione con il Test writer');
  assert.deepEqual([app.turn().action, app.turn().name, ...said(app)], ['New session with “Test writer” in', 'Girasole', 'done', 'The session is open.']);
  assert.deepEqual(launched(app), [['/work/girasole', 'codex', writer.id, false]]);
  assert.deepEqual(app.confirmations.list(), []);
});

test('the CLI and the project that are said go with the agent', async () => {
  const {
    made: [writer],
  } = agents('Test writer');
  for (const sentence of ['open a new Codex session with the Test writer in Acme API', 'nuova sessione Codex in Acme API con il Test writer', 'nuova sessione Codex Acme API con il Test writer']) {
    const app = talkingTo();
    await app.say(sentence);
    assert.deepEqual(launched(app), [['/work/acme', 'codex', writer.id, false]], sentence);
  }
});

test('“with Codex” says the CLI and is no agent’s name', () => {
  agents('Codex');
  const readings = read('nuova sessione con Codex').tries.flat();
  assert.ok(readings.some(({ cli }) => cli === 'codex'));
  assert.ok(!readings.some(({ agent }) => agent?.names.includes('codex')));
});

test('words too many to be a name, or a project that is only the word “project”, start nothing of an agent', () => {
  const agentsIn = (sentence) =>
    read(sentence)
      .tries.flat()
      .filter((reading) => reading.agent);
  assert.deepEqual(agentsIn('nuova sessione con uno due tre quattro cinque sei sette otto nove dieci undici dodici tredici quattordici'), []);
  assert.ok(agentsIn('nuova sessione con il revisore').length);
  assert.ok(!agentsIn('nuova sessione progetto con il revisore').some(({ project }) => project));
});

test('only an agent that is active and approved is heard, by its whole name, a part of it or nearly', () => {
  const { agents: profiles, made } = agents('Test writer', 'Archived writer', 'Draft writer');
  profiles.setStatus(made[1].id, 'archived');
  profiles.store.save({ ...profiles.store.get(made[2].id), approved: false });
  const names = (like) => Object.fromEntries(Object.entries(agentsCalled([like])).map(([how, all]) => [how, all.map(({ name }) => name)]));
  assert.deepEqual(names('test writer'), { same: ['Test writer'], part: [], near: [] });
  assert.deepEqual(names('writer'), { same: [], part: ['Test writer'], near: [] });
  assert.deepEqual(names('writter'), { same: [], part: [], near: ['Test writer'] });
  assert.deepEqual(names('girasole'), { same: [], part: [], near: [] });
});

test('a part of an agent’s name, or one heard wrong, is asked about and starts nothing by itself', async () => {
  for (const [sentence, outcome] of [
    ['nuova sessione con il writer', 'Is this what you want?'],
    ['nuova sessione con il writter', 'Nothing is called just that. Did you mean this?'],
  ]) {
    agents('Test writer');
    const app = talkingTo();
    await app.say(sentence);
    assert.deepEqual([titleOf(app), app.launches.length], [outcome, 0], sentence);
    assert.match(
      rowsOf(app)
        .map(({ text }) => text)
        .join(),
      /with “Test writer”/,
    );
  }
});

test('an agent nobody has is named as not found', async () => {
  agents('Test writer');
  const app = talkingTo();
  await app.say('nuova sessione con il contabile');
  assert.equal(app.launches.length, 0);
  assert.match(app.turn().outcome, /Nothing was found by the name "contabile"/);
});

test('with no project in front, the user says in which one the agent’s session opens', async () => {
  agents('Test writer');
  const app = talkingTo();
  app.world.place = null;
  await app.say('nuova sessione con il Test writer');
  assert.equal(app.launches.length, 0);
  assert.equal(rowsOf(app).length, GIRASOLE.length);
});

test('one that asks less than the folder, asked for with the app’s name alone, waits for a yes', async (t) => {
  clock(t);
  agents({ name: 'Test writer', permissions: { permissionMode: 'bypassPermissions' } });
  const app = talkingTo();
  await app.say('nuova sessione con il Test writer', 'hand');
  assert.deepEqual([app.launches.length, app.confirmations.list().length], [1, 0], 'the user’s own hand needs no question');
  const asked = app.say('nuova sessione con il Test writer', 'name');
  const open = await question(app);
  assert.match(detailsOf(open).Permissions, /^ALL SKIPPED/, 'the question says what the agent may do');
  assert.deepEqual([open.tool, app.launches.length], ['start_more_empty_sessions', 1]);
  assert.match(app.turn().outcome, /^This agent’s permissions are not the folder’s\./);
  app.confirmations.answer(open.id, false);
  await asked;
  assert.deepEqual([app.launches.length, ...said(app)], [1, 'failed', 'You said no: nothing was started.']);
});

test('an agent with the folder’s permissions opens with the name alone, as any session does', async () => {
  agents('Test writer');
  const app = talkingTo();
  await app.say('nuova sessione con il Test writer', 'name');
  assert.deepEqual([app.launches.length, app.confirmations.list().length], [1, 0]);
});

test('one that makes a worktree is asked about for that', async (t) => {
  clock(t);
  agents({ name: 'Test writer', permissions: { permissionMode: 'plan' } });
  const app = talkingTo();
  app.world.settings.worktree = true;
  const asked = app.say('nuova sessione con il Test writer', 'name');
  const open = await question(app);
  assert.match(app.turn().outcome, /^It makes a new worktree\./);
  app.confirmations.answer(open.id, true);
  await asked;
  assert.equal(app.launches.length, 1);
});

test('asking an agent starts a session with those words, after a yes that reads the agent and the whole task', async (t) => {
  clock(t);
  const {
    made: [reviewer],
  } = agents({ name: 'Reviewer', instructions: 'Secret words.' });
  const app = talkingTo();
  const asked = app.say('chiedi al Reviewer di guardare le modifiche');
  const open = await question(app);
  assert.deepEqual([open.tool, app.launches.length], ['start_session', 0]);
  assert.match(detailsOf(open).Agent, /Reviewer/);
  assert.match(detailsOf(open).Prompt, /guardare le modifiche/);
  assert.doesNotMatch(JSON.stringify(open), /Secret words/);
  assert.match(app.turn().outcome, /^A session is started with your words as its task\./);
  app.confirmations.answer(open.id, true);
  await asked;
  assert.deepEqual(launched(app), [['/work/girasole', 'claude', reviewer.id, true]]);
  assert.match(app.launches[0].spec.initialPrompt, /guardare le modifiche/);
  assert.deepEqual(said(app), ['done', 'The session is open.']);
});

test('a task for an agent is never started without its yes', async (t) => {
  clock(t);
  agents('Reviewer');
  for (const by of ['hand', 'name']) {
    const app = talkingTo();
    const asked = app.say('ask the Reviewer to look at the changes', by);
    const open = await question(app);
    app.confirmations.answer(open.id, false);
    await asked;
    assert.deepEqual([app.launches.length, ...said(app)], [0, 'failed', 'You said no: nothing was started.'], by);
  }
});

test('a question nobody answers starts nothing', async (t) => {
  clock(t);
  agents('Reviewer');
  const app = talkingTo();
  const asked = app.say('ask the Reviewer to look at the changes');
  await question(app);
  t.mock.timers.tick(60_000);
  await asked;
  assert.deepEqual([app.launches.length, app.turn().outcome], [0, 'There was no answer in time: nothing was started.']);
});

test('an agent archived or changed after the user was asked starts nothing', async (t) => {
  clock(t);
  for (const [change, why] of [
    [(profiles, id) => profiles.setStatus(id, 'archived'), /That agent cannot be used any more/],
    [(profiles, id) => profiles.update(id, { instructions: 'Now something else.' }), /changed after the user was asked/],
  ]) {
    const { agents: profiles, made } = agents('Reviewer');
    const app = talkingTo();
    const asked = app.say('ask the Reviewer to look at the changes');
    const open = await question(app);
    change(profiles, made[0].id);
    app.confirmations.answer(open.id, true);
    await asked;
    assert.equal(app.launches.length, 0);
    assert.match(app.turn().outcome, why);
  }
});

test('with no project in front each one is a choice; with a single project it is still asked about', async (t) => {
  clock(t);
  agents('Reviewer');
  const many = talkingTo();
  many.world.place = null;
  await many.say('ask the Reviewer to look at the changes');
  assert.deepEqual([titleOf(many), rowsOf(many).length, many.launches.length], ['Which one?', GIRASOLE.length, 0]);
  const one = talkingTo({ projects: GIRASOLE.slice(0, 1) });
  one.world.place = null;
  await one.say('ask the Reviewer to look at the changes');
  assert.deepEqual([titleOf(one), rowsOf(one).map(lineOf), one.launches.length], ['Is this what you want?', ['Ask “Reviewer” in Girasole'], 0]);
});

test('an agent and a session called alike: the user says which, and nothing is sent before', async () => {
  agents('Login page');
  const app = talkingTo();
  await app.say('ask Login page to run the tests');
  assert.deepEqual([titleOf(app), rowsOf(app).map(lineOf)], ['Which one?', ['Ask “Login page” in Girasole', 'Write to login page']]);
  assert.deepEqual([app.launches.length, app.sent], [0, []]);
});

test('an agent called as part of two sessions’ names: the sessions are choices beside it', async () => {
  agents('Login');
  const app = talkingTo();
  await app.say('ask Login to run the tests');
  assert.equal(titleOf(app), 'Which one?');
  assert.deepEqual(rowsOf(app).map(lineOf).sort(), ['Ask “Login” in Girasole', 'Write to login'], 'which of the two sessions is asked about next');
});

test('two agents of one name that would both be meant are not guessed', async () => {
  agents('Test writer', 'Doc writer');
  const app = talkingTo();
  await app.say('ask writer to cover the parser');
  assert.deepEqual([app.launches.length, app.confirmations.list()], [0, []]);
  assert.ok(!rowsOf(app).some(({ text }) => text.startsWith('Ask')));
});

test('two agents that both may be meant are both given, each with its own words', async () => {
  agents('Review', 'Review menu checker');
  const app = talkingTo();
  await app.say('ask review menu: is it done');
  assert.deepEqual([titleOf(app), app.launches.length, app.confirmations.list()], ['Which one?', 0, []]);
  assert.deepEqual(
    rowsOf(app)
      .map(({ text }) => text)
      .sort(),
    ['Ask “Review menu checker” in', 'Ask “Review” in'],
  );
});

test('an agent archived while the project was looked up is offered no more', async () => {
  const { agents: profiles, made } = agents('Reviewer');
  const app = talkingTo({ lookedUp: async () => profiles.setStatus(made[0].id, 'archived') });
  await app.say('ask the Reviewer to look at the changes');
  assert.deepEqual([app.launches.length, app.confirmations.list(), rowsOf(app)], [0, [], []]);
});

test('an agent named with nothing to ask it: the user is told to say what, and nothing is started', async () => {
  agents('Reviewer');
  const app = talkingTo();
  addSession(app.world, 'other', { project: 'girasole', title: 'Something else', live: null });
  await app.say('chiedi al Reviewer');
  assert.deepEqual([app.launches.length, app.confirmations.list()], [0, []]);
  assert.match(app.turn().outcome, /What do you want to say to “Reviewer”\?/);
});

test('the page of the agents, a new agent and the settings of the CLIs are each asked for by name', async () => {
  const app = talkingTo();
  for (const sentence of ['vai agli agenti', 'apri nuovo agente', 'apri impostazioni CLI e sessioni']) await app.say(sentence);
  assert.equal(app.ran.length, 3);
  assert.equal(new Set(app.ran.map((command) => JSON.stringify(command))).size, 3, 'three different places');
  assert.match(JSON.stringify(app.ran[0]), /tab-agents/);
  assert.match(JSON.stringify(app.ran[1]), /new-agent/);
  assert.match(JSON.stringify(app.ran[2]), /"agents"/);
});
