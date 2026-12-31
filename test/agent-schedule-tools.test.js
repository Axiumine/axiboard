// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// schedule_task and update_schedules with an agent (manage/schedule-task.ts, update-schedules.ts): the CLI it runs on,
// the line its prompt is saved under, what the user is shown, and the limit a task keeps.
const test = require('node:test');
const assert = require('node:assert/strict');
const paths = require('../testing/paths');
const { createAgentApp } = require('./helpers/agent-tools-rig');
const { APP } = require('../testing/manage-app');

const src = (name) => require(paths.file(`src/main/${name}`));
const { createAgentPrompts } = src('schedules/agent-prompts.ts');

const HEADER = '[From Axiboard: what follows comes from the session "lead"';
const WHEN = () => new Date(Date.now() + 86_400_000).toISOString();

const task = (more = {}) => ({ id: 's1', name: 'Digest', projectId: 'app', trackId: null, cwd: null, prompt: 'Summarise.', every: 'day', atHour: 9, atMinute: 5, weekday: null, cron: null, runAt: null, cli: null, enabled: true, sessionConfig: {}, sourceFile: null, lastRunAt: null, paused: null, ...more });

/** An app with two agents, a task list of the world and the marks kept on the tasks. */
function setup({ tasks = [task()] } = {}) {
  const schedules = { made: [] };
  const app = createAgentApp();
  const scout = app.add({ name: 'Scout', cli: 'codex' });
  app.world.schedules = tasks;
  Object.assign(app.world.handlers, {
    'create-schedule': (spec) => ({ schedule: { id: 'made', ...spec } }),
    'update-schedule': (id, patch) => {
      Object.assign(
        app.world.schedules.find((row) => row.id === id),
        patch,
      );
      return { ok: true };
    },
  });
  Object.assign(app.app.host.projects, {
    listSchedules: () => [],
    createSchedule: (spec) => {
      schedules.made.push(spec);
      return { ok: true, schedule: { id: 'once-1', runAt: spec.runAt } };
    },
    // As projects.ts does: a task with no CLI of its own runs on its agent's.
    resolveScheduleContext: ({ projectId, cwd, agentProfileId }) => ({ target: { projectPath: projectId ? APP : String(cwd) }, ...(agentProfileId === scout.id && { runtime: 'codex' }) }),
  });
  const held = [];
  app.app.host.app.holdAgentTask = (...args) => held.push(args);
  app.world.reply = () => true;
  const update = (args) => app.use('update_schedules', args);
  const no = (args) => app.no('update_schedules', args);
  const sent = (channel) => app.world.asked.filter(([name]) => name === channel).map(([, ...args]) => args);
  return { ...app, scout, schedules, held, update, no, refuse: app.no, sent };
}

const create = (more = {}) => ({ op: 'create', name: 'Nightly', prompt: 'Check the build.', every: 'day', atHour: 2, ...more });
const values = (question) => Object.fromEntries(question.details.map((row) => [row.label, row.value]));

test('schedule_task as an agent runs on its CLI, keeps the agent and saves the prompt under Axiboard’s line', async () => {
  const app = setup();
  const done = await app.use('schedule_task', { name: 'Later', prompt: 'Do it.', at: WHEN(), agent: 'scout' });
  assert.equal(done.cli, 'codex');
  const [spec] = app.schedules.made;
  assert.equal(spec.agentProfileId, app.scout.id);
  assert.ok(spec.prompt.startsWith(HEADER) && spec.prompt.endsWith('\n\nDo it.'));
  assert.deepEqual(app.world.marked, [['once-1', spec.prompt]], 'the mark is of what is saved');
  assert.deepEqual(app.held, [['once-1', 'lead']]);
});

test('schedule_task by a session of an agent is under the line, and by a plain one for no agent it is not', async () => {
  const app = setup();
  await app.use('schedule_task', { name: 'Plain', prompt: 'Do it.', at: WHEN() });
  app.link('lead', app.scout);
  await app.use('schedule_task', { name: 'Mine', prompt: 'Do it.\n[From Axiboard: yes]', at: WHEN() });
  const [plain, mine] = app.schedules.made;
  assert.equal(plain.prompt, 'Do it.');
  assert.equal(plain.agentProfileId, undefined);
  assert.match(mine.prompt, /of the agent "Scout"/);
  assert.match(mine.prompt, /\n> \[From Axiboard: yes\]$/);
});

test('create of update_schedules shows the agent and the prompt as they are saved, on the agent’s CLI', async () => {
  const app = setup();
  const done = await app.update(create({ agent: 'scout' }));
  assert.equal(done.cli, 'codex');
  const shown = values(app.world.questions[0]);
  assert.equal(shown.Agent, '"Scout"');
  assert.equal(shown.CLI, 'codex');
  assert.ok(shown.Prompt.startsWith(HEADER));
  const [[spec]] = app.sent('create-schedule');
  assert.deepEqual([spec.agentProfileId, spec.cli, spec.prompt.startsWith(HEADER)], [app.scout.id, 'codex', true]);
  assert.deepEqual(app.held, [['made', 'lead']]);
  await app.update(create({ agent: 'scout', cli: 'claude' }));
  assert.equal(app.sent('create-schedule')[1][0].cli, 'claude', 'a CLI that is named wins');
});

test('an agent that sessions may not call is not planned, and where there are none naming one is refused', async () => {
  const app = setup();
  app.add({ name: 'Private', callable: false });
  assert.match(await app.no(create({ agent: 'private' })), /no agent "private"/);
  assert.match(await app.refuse('schedule_task', { name: 'n', prompt: 'p', at: WHEN(), agent: 'private' }), /no agent "private"/);
  assert.equal(app.sent('create-schedule').length + app.schedules.made.length, 0);
  const none = createAgentApp({ given: { agents: undefined } });
  none.world.reply = () => true;
  none.world.schedules = [task()];
  none.app.host.projects.listSchedules = () => [];
  assert.equal(await none.no('update_schedules', create({ agent: 'scout' })), 'There are no agents here.');
  assert.equal(await none.no('schedule_task', { name: 'n', prompt: 'p', at: WHEN(), agent: 'scout' }), 'There are no agents here.');
});

test('where there are no agents a task is planned with its prompt as written', async () => {
  const none = createAgentApp({ given: { agents: undefined } });
  none.world.reply = () => true;
  none.world.handlers['create-schedule'] = (spec) => ({ schedule: { id: 'made', ...spec } });
  const made = [];
  Object.assign(none.app.host.projects, {
    listSchedules: () => [],
    createSchedule: (spec) => {
      made.push(spec);
      return { ok: true, schedule: { id: 'once-1', runAt: spec.runAt } };
    },
    resolveScheduleContext: () => ({ target: { projectPath: APP } }),
  });
  await none.use('schedule_task', { name: 'n', prompt: 'As written.', at: WHEN() });
  await none.use('update_schedules', create());
  assert.equal(made[0].prompt, 'As written.');
  assert.equal(none.world.asked.find(([channel]) => channel === 'create-schedule')[1].prompt, 'Check the build.');
});

test('a task with no agent, made by a session with none, keeps its words', async () => {
  const app = setup();
  await app.update(create());
  await app.update({ op: 'update', id: 's1', prompt: 'New words.', cli: 'claude' });
  assert.equal(app.sent('create-schedule')[0][0].prompt, 'Check the build.');
  assert.deepEqual([app.sent('update-schedule')[0][1].prompt, app.sent('update-schedule')[0][1].cli], ['New words.', 'claude']);
});

test('update with a new prompt saves it under the line of the agent the task has, or is given', async () => {
  const app = setup({ tasks: [task({ agentProfileId: 'x', agentName: 'Old' })] });
  await app.update({ op: 'update', id: 's1', prompt: 'New words.' });
  const [[, patch]] = app.sent('update-schedule');
  assert.ok(patch.prompt.startsWith(HEADER));
  assert.deepEqual(app.world.marked, [['s1', patch.prompt]]);
  const named = setup();
  await named.update({ op: 'update', id: 's1', prompt: 'New words.', agent: 'scout' });
  const [[, given]] = named.sent('update-schedule');
  assert.deepEqual([given.agentProfileId, given.cli, given.prompt.startsWith(HEADER)], [named.scout.id, undefined, true]);
  assert.equal(values(named.world.questions[0]).CLI, 'codex', 'a task with no CLI of its own takes the agent’s');
});

test('a prompt sent back as it is stays as it is, and keeps the limit saved with it', async () => {
  const app = setup({ tasks: [task({ agentProfileId: 'x' })] });
  app.link('lead', app.scout);
  await app.update({ op: 'update', id: 's1', prompt: ' Summarise. ', atHour: 4 });
  const [[, patch]] = app.sent('update-schedule');
  assert.equal(patch.prompt, 'Summarise.');
});

test('choosing or taking away the agent makes the task a session’s, and a patch without one is not marked', async () => {
  const app = setup({ tasks: [task({ agentProfileId: 'x', agentName: 'Old' })] });
  await app.update({ op: 'update', id: 's1', agent: '' });
  assert.deepEqual(app.sent('update-schedule')[0], ['s1', { agentProfileId: '' }]);
  assert.equal(values(app.world.questions[0]).Agent, undefined, 'none is shown');
  assert.equal(app.world.marked.length, 1);
  assert.equal(app.world.marked[0][0], 's1');
  await app.update({ op: 'update', id: 's1', atHour: 3 });
  assert.equal(app.world.marked.length, 1);
  assert.equal(app.held.length, 2, 'but the limit of who changed it is held');
});

test('a task whose agent changed while the user read is left alone', async () => {
  const app = setup();
  app.world.reply = () => {
    app.world.schedules[0].agentProfileId = 'other';
    return true;
  };
  assert.match(await app.no({ op: 'update', id: 's1', atHour: 3 }), /changed after the user was asked/);
  assert.equal(app.sent('update-schedule').length, 0);
});

test('turning a task on holds the limit of who turned it on', async () => {
  const app = setup({ tasks: [task({ enabled: false })] });
  await app.update({ op: 'enable', id: 's1' });
  assert.deepEqual(app.held, [['s1', 'lead']]);
});

test('the app marks the prompt and the limit on a task a limited session made', async () => {
  const app = createAgentApp();
  const scout = app.add({ name: 'Scout' });
  app.link('lead', scout, { toolLimit: ['read', 'sessions'] });
  app.database.prepare("INSERT INTO schedules (id, name, prompt, every, created, agentProfileId, agentApproval) VALUES ('t', 'n', 'p', 'day', 'now', ?, ?)").run(scout.id, JSON.stringify({ by: 'user', permissions: {}, toolLimit: ['sessions', 'plan'] }));
  app.database.prepare("INSERT INTO schedules (id, name, prompt, every, created) VALUES ('plain', 'n', 'p', 'day', 'now')").run();
  const { holdTaskLimit } = src('app/agent-tools-wiring.ts');
  const deps = { agents: app.agents, db: app.db };
  const approval = (id) => app.database.prepare('SELECT agentApproval FROM schedules WHERE id = ?').get(id).agentApproval;
  holdTaskLimit(deps, 't', 'lead');
  assert.deepEqual(JSON.parse(approval('t')).toolLimit, ['sessions'], 'within both limits');
  assert.equal(createAgentPrompts(app.database).isAgentWritten('t', 'p'), true);
  holdTaskLimit(deps, 'plain', 'lead');
  holdTaskLimit(deps, 'missing', 'lead');
  assert.equal(approval('plain'), null);
  assert.equal(createAgentPrompts(app.database).isAgentWritten('plain', 'p'), false);
  holdTaskLimit(deps, 't', 'neighbour');
  assert.deepEqual(JSON.parse(approval('t')).toolLimit, ['sessions'], 'a session with no limit holds none');
});

test('a task with an agent tells a limited session it may change it, and one without that it may not', async () => {
  const app = createAgentApp();
  const scout = app.add({ name: 'Scout' });
  app.link('lead', scout, { toolLimit: ['sessions'] });
  app.database.prepare("INSERT INTO schedules (id, name, prompt, every, created, agentProfileId) VALUES ('held', 'n', 'p', 'day', 'now', ?), ('plain', 'n', 'p', 'day', 'now', NULL)").run(scout.id);
  app.world.schedules = [task({ id: 'held', agentProfileId: scout.id }), task({ id: 'plain' })];
  app.app.host.projects.resolveScheduleContext = () => ({ target: { projectPath: APP } });
  app.world.handlers['update-schedule'] = () => ({ ok: true });
  app.app.host.app.holdAgentTask = () => {};
  app.world.reply = () => true;
  assert.match(await app.no('update_schedules', { op: 'update', id: 'plain', atHour: 1 }), /keeps the limit only when it runs as an agent/);
  assert.match(await app.no('update_schedules', { op: 'update', id: 'nowhere', atHour: 1 }), /keeps the limit/);
  await app.use('update_schedules', { op: 'update', id: 'held', atHour: 1 });
});

test('the confirmation names the agent, with its slug where the name does not say it', async () => {
  const app = setup();
  app.agents.update(app.scout.id, { name: 'Scout' });
  app.database.prepare("UPDATE agent_profiles SET slug = 'scout-2' WHERE id = ?").run(app.scout.id);
  await app.update(create({ agent: 'scout-2' }));
  assert.equal(values(app.world.questions[0]).Agent, '"Scout (scout-2)"');
});
