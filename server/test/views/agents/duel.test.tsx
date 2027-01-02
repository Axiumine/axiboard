// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Try with two agents: started from a line of the plan or the todos after a yes, compared side by side or one at a time,
// and one of the two kept after a yes.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { ProjectPlan } from '@axiboard/shared/remote/dto';
import type { ViewTarget } from '../../../src/ui/contract';
import { VIEWS } from '../../../src/views/agents/index';
import { VIEWS as PLAN } from '../../../src/views/plan/index';
import { createFakeLink } from '../../support/fake-link';
import { answer, notice, titleOfDialog } from '../screen';
import { viewIn, wait } from '../support/pick';
import { renderView } from '../support/screens';
import { engine, open, row } from './fixtures';

const diff = 'diff --git a/a.ts b/a.ts\n--- a/a.ts\n+++ b/a.ts\n@@ -1 +1 @@\n-old line\n+new line\n';
const side = (over: Record<string, unknown> = {}) => ({
  slot: 0,
  profileName: 'Reviewer',
  cli: 'claude',
  sessionId: 's1',
  worktreePath: '/work/fernwood-a',
  branch: 'try/add-a',
  running: true,
  files: Array.from({ length: 8 }, (_, at) => ({ path: `f${at}.ts`, added: at, removed: 1 })),
  diff,
  risks: ['Changes a workflow'],
  costUsd: 0.5,
  tokens: 12_000,
  ...over,
});
const other = side({ slot: 1, profileName: 'Second', cli: 'codex', sessionId: 's2', branch: 'try/add-b', running: false, files: [], diff: '', risks: [], costUsd: null });
const duel = (over: Record<string, unknown> = {}) => ({ id: 'd1', title: 'Add the tide table', kept: null, sides: [side(), other], ...over });

async function compare(answers: Record<string, unknown> = {}, width = 140) {
  const link = createFakeLink({ 'get-agent-duel': duel(), 'keep-agent-duel': { ok: true }, ...answers });
  const screen = await renderView(viewIn(VIEWS, 'agents.duel'), { sessionId: 's1' }, link, { width, height: 50 });
  return { link, screen };
}

test('where there is room the two tries stand side by side, with their files, risks, cost and diff', async () => {
  const { screen, link } = await compare();
  const frame = await screen.frame();
  assert.match(frame, /Add the tide table/);
  assert.match(frame, /Reviewer \(claude\) · running[\s\S]*try\/add-a[\s\S]*8 files, \+28 −8 · 12k tokens, about \$0\.50/);
  assert.match(frame, /Second \(codex\)/);
  assert.match(frame, /Changes a workflow[\s\S]*f5\.ts \+5 −1[\s\S]*and 2 more[\s\S]*new line/);
  assert.match(frame, /No change yet\./);
  // Side by side, the one Return keeps is marked.
  assert.match(frame, /› Reviewer \(claude\)/);
  assert.ok(!frame.includes('› Second'));
  await screen.press('r');
  assert.equal(link.callsOf('get-agent-duel').length, 2);
  await screen.press('o');
  assert.deepEqual(screen.place(), { viewId: 'terminal.live', target: { sessionId: 's1' } });
  await screen.press('tab');
  assert.match(await screen.frame(), /› Second \(codex\)/);
  await screen.press('o');
  assert.deepEqual(screen.place(), { viewId: 'terminal.live', target: { sessionId: 's2' } });
});

test('a carriage return inside a line of the diff does not hide what stands before it', async () => {
  const sneaky = diff.replace('+new line', '+run()\r harmless');
  const { screen } = await compare({ 'get-agent-duel': duel({ sides: [side({ diff: sneaky })] }) }, 80);
  assert.match(await screen.frame(), /run\(\)␍ harmless/);
});

test('where there is not, one at a time, and "Keep this one" asks first and archives the other', async () => {
  const { screen, link } = await compare({}, 80);
  assert.match(await screen.frame(), /Try 1 of 2[\s\S]*Reviewer/);
  await screen.press('tab');
  assert.match(await screen.frame(), /Try 2 of 2[\s\S]*Second \(codex\)[\s\S]*price not known[\s\S]*No change yet\./);
  await screen.press('return');
  assert.equal(titleOfDialog(screen), 'Keep this one');
  await answer(screen, false);
  assert.equal(link.callsOf('keep-agent-duel').length, 0);
  link.answer('get-agent-duel', duel({ kept: 1 }));
  await screen.press('return');
  await answer(screen, true);
  assert.deepEqual(link.callsOf('keep-agent-duel'), [['d1', 1]]);
  assert.match(await screen.frame(), /The other session is archived[\s\S]*Second \(codex\) · Kept/);
  assert.ok(!screen.hints().some((hint) => hint.label === 'keep this one'));
});

test('Return and Escape are the find of the diff while it is open, and what is refused is said', async () => {
  const { screen } = await compare({ 'keep-agent-duel': { error: 'There is no such try.' } });
  await screen.press('/', 'return');
  assert.equal(screen.hosts.dialogs.asked.get().length, 0);
  await screen.press('escape', 'return');
  await answer(screen, true);
  assert.equal(notice(screen), 'There is no such try.');
  await screen.press('escape');
  assert.equal(screen.place().viewId, 'agents.duel');
});

test('a session of no try, a try with no run, and a refusal say so', async () => {
  const none = await compare({ 'get-agent-duel': null });
  assert.match(await none.screen.frame(), /This session is not one of a two-agent try\./);
  const empty = await compare({ 'get-agent-duel': duel({ sides: [] }) });
  assert.ok(!empty.screen.hints().some((hint) => hint.label === 'open session'));
  const one = await compare({ 'get-agent-duel': duel({ sides: [side()] }) });
  assert.ok(!one.screen.hints().some((hint) => hint.label === 'other try'));
  const refused = await compare({ 'get-agent-duel': { error: 'No project.' } });
  assert.match(await refused.screen.frame(), /No project\./);
});

const two = [row(), row({ id: 'a2', name: 'Second', cli: 'codex' })];
const target = { projectId: 'p1', focusOn: { title: 'Add the tide table', prompt: 'Add it' } };

async function start(agents = two, repositories = ['/work/fernwood', '/work/fernwood/api'], at: ViewTarget = target, answers: Record<string, unknown> = {}) {
  const link = engine({ 'get-agent-profiles': agents }, { 'get-agent-duel-repositories': repositories, 'start-agent-duel': { sessionId: 'n1' }, 'get-effective-settings': {}, ...answers });
  const screen = await open('agents.duel-start', at, link);
  return { link, screen };
}

test('both start after a yes to what it costs, two agents of different CLIs first', async () => {
  const { screen, link } = await start();
  assert.match(await screen.frame(), /Add the tide table[\s\S]*Repository[\s\S]*Reviewer \(claude\)[\s\S]*Second \(codex\)[\s\S]*about double/);
  await screen.press('ctrl+s');
  assert.equal(titleOfDialog(screen), 'Try with two agents');
  const [asked] = screen.hosts.dialogs.asked.get();
  assert.match(asked?.kind === 'confirm' ? asked.text : '', /Add the tide table[\s\S]*Reviewer and Second, in \/work\/fernwood\./);
  await answer(screen, false);
  assert.equal(link.callsOf('start-agent-duel').length, 0);
  await screen.press('right', 'ctrl+s');
  await answer(screen, true);
  assert.deepEqual(link.callsOf('start-agent-duel'), [[{ projectId: 'p1', title: 'Add the tide table', prompt: 'Add it', profileIds: ['a1', 'a2'], folder: '/work/fernwood/api' }]]);
  assert.match(notice(screen) ?? '', /Both started/);
});

test('the same agent twice does not start, and a refusal is said', async () => {
  const { screen, link } = await start(two, ['/work/fernwood'], target, { 'start-agent-duel': { error: 'No worktree.' } });
  assert.ok(!(await screen.frame()).includes('Repository'));
  await screen.press('tab', 'right', 'ctrl+s');
  assert.equal(notice(screen), 'Choose two different agents that can start.');
  await screen.press('right', 'ctrl+s');
  await answer(screen, true);
  assert.equal(notice(screen), 'No worktree.');
  assert.equal(link.callsOf('start-agent-duel').length, 1);
  await screen.press('escape');
  assert.equal(screen.place().viewId, 'agents.duel-start');
});

test('while both are starting, the form does not ask again', async () => {
  const { screen, link } = await start(two, ['/work/fernwood'], target, { 'start-agent-duel': () => new Promise(() => undefined) });
  await screen.press('ctrl+s');
  assert.ok(!(await screen.frame()).includes('Starting…'), 'nothing starts before the yes');
  await answer(screen, true);
  assert.match(await screen.frame(), /Starting…/);
  await screen.press('ctrl+s');
  assert.equal(screen.hosts.dialogs.asked.get().length, 0);
  assert.equal(link.callsOf('start-agent-duel').length, 1);
});

const askedText = (screen: Awaited<ReturnType<typeof start>>['screen']): string => {
  const [dialog] = screen.hosts.dialogs.asked.get();
  return dialog?.kind === 'confirm' ? dialog.text : '';
};

test('the yes says what each agent may do without asking, its own permissions over those of the folder', async () => {
  const plain = await start(two, ['/work/fernwood']);
  await plain.screen.press('ctrl+s');
  assert.match(askedText(plain.screen), /Reviewer may: Claude Code's own setting\. A question of permission waits for you\.\nSecond may: Sandbox .+, approval .+\./);
  assert.deepEqual(plain.link.callsOf('get-effective-settings'), [['/work/fernwood']]);
  const careful = [row({ permissions: { permissionMode: 'plan' } }), row({ id: 'a2', name: 'Second', cli: 'codex' })];
  const skipping = await start(careful, ['/work/fernwood'], target, { 'get-effective-settings': { dangerouslySkipPermissions: true } });
  await skipping.screen.press('ctrl+s');
  assert.match(askedText(skipping.screen), /Reviewer may: Plan Mode\. .*\nSecond may: Bypass approvals and sandbox: no sandbox and nothing is asked\./);
});

test('without the settings of the folder nothing is asked, and a second ctrl+s while they are read does nothing', async () => {
  const failed = await start(two, ['/work/fernwood'], target, {
    'get-effective-settings': () => {
      throw new Error('No settings.');
    },
  });
  await failed.screen.press('ctrl+s');
  assert.equal(notice(failed.screen), 'No settings.');
  assert.equal(failed.screen.hosts.dialogs.asked.get().length, 0);
  const slow = await start(two, ['/work/fernwood'], target, { 'get-effective-settings': () => new Promise(() => undefined) });
  await slow.screen.press('ctrl+s', 'ctrl+s');
  assert.equal(slow.link.callsOf('get-effective-settings').length, 1);
});

test('with one agent, or no repository, it says what is needed', async () => {
  const alone = await start([row()]);
  assert.match(await alone.screen.frame(), /Two agents are needed/);
  await alone.screen.press('escape');
  const bare = await start(two, []);
  assert.match(await bare.screen.frame(), /A try needs a git repository/);
  const untitled = await start(two, ['/work/fernwood'], { projectId: 'p1' });
  assert.match(await untitled.screen.frame(), /First/);
});

const plan: ProjectPlan = {
  plan: { phases: [], done: 0, total: 0, next: null },
  todos: [{ id: 't1', line: 1, text: 'Write the docs', done: false }],
  planPath: 'plan.md',
  trackerPath: 'plan-tracker.md',
  todosPath: 'todos.md',
  hasPlan: true,
  hasTracker: true,
  hasTodos: true,
  store: 'db',
};

test('t on a line of the todos tries it with two agents', async () => {
  const link = createFakeLink({ 'get-project-plan': plan });
  const screen = await renderView(viewIn(PLAN, 'plan.todos'), { projectId: 'w' }, link, { width: 100, height: 30 });
  await screen.run(() => wait(10));
  await screen.press('t');
  assert.equal(screen.place().viewId, 'agents.duel-start');
  assert.equal(screen.place().target.focusOn?.['title'], 'Write the docs');
  assert.match(screen.place().target.focusOn?.['prompt'] ?? '', /Write the docs/);
  const old = await renderView(viewIn(PLAN, 'plan.todos'), { projectId: 'w' }, createFakeLink({ 'get-project-plan': plan }, { missing: ['start-agent-duel'] }), { width: 100, height: 30 });
  await old.run(() => wait(10));
  assert.ok(!old.hints().some((hint) => hint.label === 'two agents'));
});
