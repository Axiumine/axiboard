// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// "Hand over tonight": what is ticked and chosen, what is read before the yes, and what is sent.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { AgentCli, AgentPermissions } from '@axiboard/shared/agent-profile';
import { isRecord } from '@axiboard/shared/is-record';
import type { WorktreeSettings } from '@axiboard/shared/remote/dto-git';
import { postCreateOf, previewText, type Plan } from '../../../src/views/away/hand-over-text';
import { VIEWS } from '../../../src/views/away/index';
import { pressKey } from '../../support/keys';
import { engine, project, row, store, type Computer } from '../agents/fixtures';
import { answer, notice, pause, titleOfDialog } from '../screen';
import { viewIn } from '../support/pick';
import { renderView } from '../support/screens';

const ENTRIES = [
  { kind: 'todo', id: 't1', text: 'Fix the cart', phase: null, taken: '' },
  { kind: 'item', id: 'i1', text: 'Add the tax', phase: 'Checkout', taken: '' },
  { kind: 'todo', id: 't2', text: 'Taken one', phase: null, taken: 'Already handed over.' },
];
const REPOSITORIES = [
  { path: '/work/fernwood', name: 'fernwood' },
  { path: '/work/extra', name: 'extra' },
];
const SETTINGS = { reserveDay: 0, reserveNight: 0, nightFrom: '22:00', nightTo: '07:00', unread: 'start', morningAt: '' };
const CHECK = {
  ok: false,
  cli: 'claude',
  account: 'Personal',
  billing: 'subscription',
  problems: [
    { level: 'warn', code: 'a', text: 'A key is set in the shell' },
    { level: 'stop', code: 'b', text: 'The quota is used up' },
  ],
  notes: ['A note of the check'],
};
const WORKTREES = { ok: true, settings: { postCreateCmd: 'npm ci', postCreateForAgents: true } };
const PROJECTS = [project(), project({ id: 'p2', name: 'Alder Site', root: '/work/alder' }), project({ id: 'p3', name: 'Over', status: 'done' })];

const answers = (over: Record<string, unknown> = {}) => ({
  ...store(PROJECTS),
  'get-unattended-settings': SETTINGS,
  'get-hand-over-choices': { entries: ENTRIES, repositories: REPOSITORIES },
  'get-effective-settings': { permissionMode: 'plan', preLaunchCmd: 'nvm use', addDirs: '/work/shared' },
  'get-worktree-settings': WORKTREES,
  'hand-over-tonight': { ok: true, queued: 1 },
  ...over,
});

const computer = (over: Computer = {}): Computer => ({
  'get-agent-profiles': [row({ permissions: { permissionMode: 'acceptEdits' } }), row({ id: 'a2', name: 'Coder', cli: 'codex' })],
  'check-agent-start': CHECK,
  ...over,
});

const OPENED = { projectId: 'p1', focusOn: { text: 'Fix the cart' } };

async function view(over: Record<string, unknown> = {}, options: { computer?: Computer; target?: Parameters<typeof renderView>[1]; height?: number } = {}) {
  const link = engine(computer(options.computer), answers(over));
  const screen = await renderView(viewIn(VIEWS, 'away.hand-over'), options.target ?? OPENED, link, { width: 120, height: options.height ?? 50 });
  return { link, screen };
}

/** The first request that was sent, without its times, which are of now. */
function sent(link: Awaited<ReturnType<typeof view>>['link']): Record<string, unknown> {
  const request = link.callsOf('hand-over-tonight')[0]?.[0];
  assert.ok(isRecord(request));
  return { ...request, startAt: 0, until: 0 };
}

test('the entry it was opened from is ticked, and the preview says what runs, with what, and what it may not do', async () => {
  const { screen, link } = await view();
  const list = await screen.frame();
  for (const words of [/Project: Fernwood Shop/, /Repository: fernwood/, /Agent: Reviewer/, /Start at: 22:00/, /At once: 2/, /\[x\] Fix the cart/, /\[ \] Add the tax/, /\[-\] Taken one/, /Claude asks for permission here \(Accept Edits\)\./]) assert.match(list, words);
  await screen.press('ctrl+s');
  const preview = await screen.frame();
  for (const words of [
    /Fix the cart \(Todo\)/,
    /Permissions: Accept Edits/,
    /Claude asks for permission here \(Accept Edits\)\./,
    /Runs first in each new worktree: npm ci/,
    /Runs before the CLI: nvm use/,
    /Claude account: Personal/,
    /Cannot start now: The quota is used up/,
    /Warning: A key is set/,
    /Nothing is merged or pushed/,
  ])
    assert.match(preview, words);
  assert.equal(link.callsOf('hand-over-tonight').length, 0);
});

test('the preview starts on No, and the yes sends what was read', async () => {
  const { screen, link } = await view();
  await screen.press('ctrl+s', 'return');
  assert.match(await screen.frame(), /\[x\] Fix the cart/);
  assert.equal(link.callsOf('hand-over-tonight').length, 0);
  await screen.press('ctrl+s');
  await pause(screen, 300);
  await screen.press('tab', 'return');
  assert.deepEqual(link.callsOf('hand-over-tonight').length, 1);
  assert.equal(notice(screen), 'Handed over: 1.');
  assert.deepEqual(sent(link), { projectId: 'p1', repository: '/work/fernwood', profileId: 'a1', parallel: 2, entryIds: ['t1'], startAt: 0, until: 0 });
});

test('tab or an arrow sent with its Enter in one go hands nothing over', async () => {
  const { screen, link } = await view();
  await screen.press('ctrl+s');
  await pause(screen, 300);
  for (const first of ['tab', 'left']) {
    await screen.run(() => {
      pressKey(screen.setup.mockInput, first);
      pressKey(screen.setup.mockInput, 'return');
    });
    assert.match(await screen.frame(), /\[› No ‹]/);
  }
  assert.equal(link.callsOf('hand-over-tonight').length, 0);
  // Apart, the first says what Enter allows.
  await screen.press('tab');
  assert.match(await screen.frame(), /Hand over\? Enter allows it, any other key goes back/);
  assert.equal(link.callsOf('hand-over-tonight').length, 0);
  await screen.press('return');
  assert.equal(link.callsOf('hand-over-tonight').length, 1);
});

test('what changes behind the preview is not what the yes sends', async () => {
  const { screen, link } = await view();
  await screen.press('ctrl+s');
  link.answer('get-hand-over-choices', { entries: ENTRIES.slice(1), repositories: REPOSITORIES.slice(1) });
  link.answer('get-agent-profiles', [row({ id: 'a0', name: 'Newcomer', permissions: { dangerouslySkipPermissions: true } })]);
  await screen.run(() => link.emit('project-plan-changed', 'p1'));
  await screen.run(() => link.emit('agent-profiles-changed'));
  await pause(screen, 300);
  await screen.press('tab', 'return');
  assert.deepEqual(sent(link), { projectId: 'p1', repository: '/work/fernwood', profileId: 'a1', parallel: 2, entryIds: ['t1'], startAt: 0, until: 0 });
});

test('a yes is not taken before the end was on screen, and escape goes back', async () => {
  const { screen, link } = await view({}, { height: 12 });
  await screen.press('ctrl+s');
  await pause(screen, 300);
  await screen.press('right', 'return');
  assert.match(notice(screen) ?? '', /Read to the end first/);
  assert.equal(link.callsOf('hand-over-tonight').length, 0);
  await screen.press('end');
  await pause(screen, 300);
  await screen.click('Hand over ‹');
  assert.equal(link.callsOf('hand-over-tonight').length, 1);
  const back = await view();
  await back.screen.press('ctrl+s', 'escape');
  assert.match(await back.screen.frame(), /At once: 2/);
});

test('what the computer refuses is said, and the list is back', async () => {
  const { screen } = await view({ 'hand-over-tonight': { error: 'The agent was deleted.' } });
  await screen.press('ctrl+s');
  await pause(screen, 300);
  await screen.press('left', 'return');
  assert.equal(notice(screen), 'The agent was deleted.');
  assert.match(await screen.frame(), /At once: 2/);
});

test('the project, the repository, the agent, the hours and how many at once are changed on their rows', async () => {
  const { screen, link } = await view();
  const change = async (value: string | null): Promise<void> => {
    await screen.press('return');
    await answer(screen, value);
  };
  await change(null);
  await change('p1');
  await screen.press('down');
  await change('/work/extra');
  await screen.press('down');
  await change('a2');
  await screen.press('down');
  await change('23:00');
  await change('late');
  assert.equal(notice(screen), 'Write the time as HH:MM.');
  await screen.press('down');
  await change('06:30');
  await change(null);
  await screen.press('down');
  await change('3');
  const frame = await screen.frame();
  for (const words of [/Repository: extra/, /Agent: Coder/, /Start at: 23:00/, /Not after: 06:30/, /At once: 3/]) assert.match(frame, words);
  await screen.press('ctrl+s');
  await pause(screen, 300);
  assert.match(await screen.frame(), /Sandbox Default/);
  await screen.press('tab', 'return');
  assert.deepEqual(sent(link), { projectId: 'p1', repository: '/work/extra', profileId: 'a2', parallel: 3, entryIds: ['t1'], startAt: 0, until: 0 });
});

test('another project starts with nothing ticked', async () => {
  const { screen, link } = await view();
  await screen.press('return');
  await answer(screen, 'p2');
  assert.match(await screen.frame(), /Project: Alder Site/);
  assert.deepEqual(link.callsOf('get-hand-over-choices').at(-1), ['p2']);
  await screen.press('ctrl+s');
  assert.equal(notice(screen), 'Choose at least one todo or item.');
});

test('space ticks and unticks an entry, and one that is taken says why', async () => {
  const { screen } = await view({}, { target: {} });
  assert.match(await screen.frame(), /Project: Alder Site/);
  await screen.press('end', 'space');
  assert.equal(notice(screen), 'Already handed over.');
  await screen.press('up', 'space');
  assert.match(await screen.frame(), /\[x\] Add the tax/);
  await screen.press('space');
  assert.match(await screen.frame(), /\[ \] Add the tax/);
  await screen.click('Fix the cart');
  await screen.click('Fix the cart');
  assert.match(await screen.frame(), /\[x\] Fix the cart/);
});

test('the row of the button reviews too, and no more than twenty go at once', async () => {
  const many = Array.from({ length: 21 }, (_, at) => ({ kind: 'todo', id: `t${at}`, text: `Task ${at}`, phase: null, taken: '' }));
  const { screen } = await view({ 'get-hand-over-choices': { entries: many, repositories: REPOSITORIES.slice(0, 1) } }, { target: { projectId: 'p1' } });
  assert.doesNotMatch(await screen.frame(), /Repository:/);
  await screen.press('end');
  for (let at = 0; at < many.length; at += 1) await screen.press('space', 'up');
  await screen.press('ctrl+s');
  assert.equal(notice(screen), 'Choose at most 20 at once.');
  await screen.press('home', 'down', 'down', 'down', 'down', 'down', 'space');
  assert.equal(titleOfDialog(screen), undefined);
  assert.equal(notice(screen), 'Choose at most 20 at once.');
});

test('with no project, no agent or nothing to choose it says so', async () => {
  const none = await view({ ...store([]) });
  assert.match(await none.screen.frame(), /Add a project first/);
  const noAgent = await view({}, { computer: { 'get-agent-profiles': [] } });
  assert.match(await noAgent.screen.frame(), /No agent can start a session yet/);
  const refused = await view({ 'get-hand-over-choices': { error: 'This project has no repository.' } });
  assert.match(await refused.screen.frame(), /This project has no repository/);
  const empty = await view({ 'get-hand-over-choices': { entries: [], repositories: REPOSITORIES } });
  assert.match(await empty.screen.frame(), /No open todo or plan item/);
  await empty.screen.press('escape');
});

test('a check that cannot be made is said, and nothing is previewed', async () => {
  const { screen } = await view({}, { computer: { 'check-agent-start': { error: 'No CLI.' } } });
  await screen.press('ctrl+s');
  assert.equal(notice(screen), 'No CLI.');
  assert.match(await screen.frame(), /At once: 2/);
});

test('with no settings to read and no worktree settings the preview has neither', async () => {
  const link = engine(computer(), answers({ 'get-effective-settings': null }), { missing: ['get-worktree-settings'] });
  const screen = await renderView(viewIn(VIEWS, 'away.hand-over'), OPENED, link, { width: 120, height: 50 });
  await screen.press('ctrl+s');
  assert.doesNotMatch(await screen.frame(), /Runs first|Runs before/);
  const other = await view({ 'get-worktree-settings': { ok: false } });
  await other.screen.press('ctrl+s');
  assert.doesNotMatch(await other.screen.frame(), /Runs first/);
  const odd = await view({ 'get-worktree-settings': null });
  await odd.screen.press('ctrl+s');
  assert.doesNotMatch(await odd.screen.frame(), /Runs first/);
});

const plan = (cli: AgentCli, permissions: AgentPermissions, folder: Record<string, unknown> = {}): Plan => ({
  agent: row({ cli, permissions }),
  project: 'Fernwood Shop',
  repository: '/work/fernwood',
  entries: [{ kind: 'item', id: 'i1', text: 'Add the tax', phase: 'Checkout', taken: '' }],
  parallel: 1,
  startAt: Date.now(),
  until: Date.now() + 1000,
  folder,
  check: { ok: true, cli, account: null, billing: 'unknown', problems: [], notes: [] },
  postCreate: '',
});

test('the permissions are said as the computer will put them: the agent over the folder', () => {
  const skips = { dangerouslySkipPermissions: true };
  assert.match(previewText(plan('claude', skips)), /Skip all permission prompts/);
  assert.match(previewText(plan('claude', { permissionMode: 'bypassPermissions' })), /Skip all permission prompts/);
  assert.match(previewText(plan('claude', {}, skips)), /Skip all permission prompts/);
  // The agent asks for a mode: the bypass of the folder does not hold.
  assert.match(previewText(plan('claude', { permissionMode: 'plan' }, skips)), /Permissions: Plan Mode/);
  // The mode of Claude Code's own settings is not known here: nothing is said of it, nor of Auto.
  assert.match(previewText(plan('claude', {})), /Permissions: Claude Code's own setting\.\n/);
  assert.doesNotMatch(previewText(plan('claude', {})), /question of permission|asks for permission/);
  assert.match(previewText(plan('claude', { permissionMode: 'auto' })), /Permissions: Auto\.\n/);
  // A mode that asks is said once, by the desktop's line.
  const asking = previewText(plan('claude', { permissionMode: 'default' }));
  assert.match(asking, /Permissions: Manual\.\nClaude asks for permission here \(Manual\)\./);
  assert.doesNotMatch(asking, /question of permission/);
  assert.match(previewText(plan('claude', { permissionMode: 'dontAsk' })), /Permissions: Don't Ask\. What is not allowed is refused, with no question\./);
  // The new worktree is attached to the project, and what is attached is trusted (app/folder-trust.ts).
  assert.match(previewText(plan('claude', {})), /Claude Code is told to trust it/);
  assert.match(previewText(plan('claude', {}, { permissionMode: 'later' })), /Permissions: later/);
  assert.match(previewText(plan('codex', skips)), /Bypass approvals and sandbox/);
  assert.match(previewText(plan('codex', { codexSandbox: 'read-only', codexApproval: 'never' })), /Sandbox Read Only, approval Never/);
  assert.match(previewText(plan('opencode', skips)), /Auto-approve permissions/);
  assert.match(previewText(plan('opencode', {})), /As OpenCode’s own configuration says/);
  assert.match(previewText(plan('claude', {}, { customArgs: '--x', allowedTools: 'Bash' })), /Custom arguments: --x\nAllowed without asking: Bash/);
});

test('the command of a new worktree runs only where the project says so for agents, and never for OpenCode', () => {
  const settings: WorktreeSettings = { pathTemplate: '', copyPatterns: [], copyIgnores: [], postCreateCmd: 'npm ci', postCreateForAgents: true, preRemoveCmd: '', startAfterCreate: 'none', sortOrder: 'default', collapsedGroups: [] };
  assert.equal(postCreateOf(settings, 'claude'), 'npm ci');
  assert.equal(postCreateOf(settings, 'opencode'), '');
  assert.equal(postCreateOf({ ...settings, postCreateForAgents: false }, 'claude'), '');
  assert.equal(postCreateOf(null, 'claude'), '');
});

test("with the settings of the folder unread, the mode of the agent's own is said, and no other", async () => {
  const unread = { 'get-effective-settings': () => Promise.reject(new Error('Not here.')) };
  const own = await view(unread);
  assert.match(await own.screen.frame(), /Claude asks for permission here \(Accept Edits\)\./);
  await own.screen.destroy();
  const none = await view(unread, { computer: { 'get-agent-profiles': [row()] } });
  const frame = await none.screen.frame();
  assert.match(frame, /Agent: Reviewer/);
  assert.doesNotMatch(frame, /Claude asks for permission/);
  await none.screen.destroy();
});
