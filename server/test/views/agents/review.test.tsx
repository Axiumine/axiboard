// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A review of a session's work: what will be sent is shown and needs a yes, the verdicts so far are listed, and a commit
// a rule holds can be let land after a yes to its reason.
import { TRIAL_WORDS } from '@axiboard/shared/agents-away-trials';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { answer, notice, titleOfDialog } from '../screen';
import { at } from '../support/pick';
import { engine, open, row, type Computer } from './fixtures';

const COMMIT = 'a'.repeat(40);
const landing = { projectId: 'p1', folderPath: '/work/fernwood', commit: COMMIT, reason: 'This commit has no pass.' };
const preview = (over: Record<string, unknown> = {}) => ({
  provider: 'OpenAI',
  cli: 'codex',
  folder: '/work/fernwood',
  folders: ['/work/fernwood', '/work/fernwood/api'],
  sameCli: false,
  clis: [
    { id: 'codex', label: 'Codex' },
    { id: 'claude', label: 'Claude Code' },
  ],
  files: 2,
  chars: 1500,
  masked: 0,
  cut: false,
  landing,
  ...over,
});

const verdict = (over: Record<string, unknown> = {}) => ({
  id: 'r1',
  projectId: 'p1',
  folder: '/work/fernwood',
  branch: 'feat/tides',
  profileName: 'Reviewer',
  commit: 'b'.repeat(40),
  dirty: 'x',
  at: '2026-12-20T10:00:00Z',
  stale: true,
  verdict: 'issues',
  summary: 'Two problems.\u001b[2J',
  findings: [
    { severity: 'high', file: 'a.ts', line: 3, text: 'A null is read' },
    { severity: 'low', file: 'b.ts', line: null, text: 'An odd name' },
  ],
  ...over,
});

const agents = [row({ id: 'a1', name: 'Coder' }), row({ id: 'a2', name: 'Reviewer' })];

async function view(answers: Record<string, unknown> = {}, computer: Computer = {}) {
  const verdicts = [verdict(), verdict({ id: 'r2', verdict: 'pass', dirty: '', stale: false, summary: '', findings: [] })];
  const link = engine({ 'get-agent-profiles': agents, ...computer }, { 'preview-agent-review': preview(), 'get-agent-reviews': verdicts, 'ask-agent-review': verdict(), 'allow-agent-landing': { ok: true }, ...answers });
  const screen = await open('agents.review', { sessionId: 's1' }, link);
  return { link, screen };
}

test('what will be sent is shown with the verdicts so far, and nothing goes before a yes', async () => {
  const { screen, link } = await view();
  const frame = await screen.frame();
  assert.match(frame, /Reviewer: Reviewer[\s\S]*CLI: Codex · Repository: \/work\/fernwood/);
  assert.match(frame, /The request, the plan and the diff of 2 files[\s\S]*go to OpenAI/);
  assert.match(frame, /This commit has no pass\. Press l to let it land anyway…/);
  assert.match(frame, /issues Reviewer · bbbbbbbb and uncommitted changes[\s\S]*Outdated[\s\S]*Two problems\./);
  assert.match(frame, /high a\.ts:3 A null is read[\s\S]*low b\.ts An odd name[\s\S]*pass Reviewer · bbbbbbbb ·/);
  await screen.press('return');
  assert.equal(titleOfDialog(screen), 'Ask a review');
  await answer(screen, false);
  assert.equal(link.callsOf('ask-agent-review').length, 0);
  await screen.press('return');
  await answer(screen, true);
  assert.deepEqual(link.callsOf('ask-agent-review'), [[{ sessionId: 's1', profileId: 'a2' }]]);
  assert.equal(link.callsOf('get-agent-reviews').length, 2);
});

test('the reviewer, its CLI and the repository are picked', async () => {
  const { screen, link } = await view();
  for (const [key, picked] of [
    ['a', 'a1'],
    ['c', 'claude'],
    ['p', '/work/fernwood/api'],
  ] as const) {
    await screen.press(key);
    await answer(screen, picked);
  }
  assert.deepEqual(link.callsOf('preview-agent-review').at(-1), [{ sessionId: 's1', profileId: 'a1', cli: 'claude', folder: '/work/fernwood/api' }]);
  const reads = link.callsOf('preview-agent-review').length;
  await screen.press('c');
  await answer(screen, null);
  assert.equal(link.callsOf('preview-agent-review').length, reads);
  await screen.run(() => link.emit('cli-busy-state', 's1', false));
  assert.equal(link.callsOf('preview-agent-review').length, reads + 1);
});

test('a commit a rule holds is let land only after a yes to its reason', async () => {
  const { screen, link } = await view();
  await screen.press('l');
  const [asked] = screen.hosts.dialogs.asked.get();
  assert.match(asked?.kind === 'confirm' ? asked.text : '', /This commit has no pass\.[\s\S]*Let it land without a pass\?/);
  await answer(screen, false);
  assert.equal(link.callsOf('allow-agent-landing').length, 0);
  link.answer('preview-agent-review', preview({ landing: null, folders: ['/work/fernwood'] }));
  await screen.press('l');
  await answer(screen, true);
  assert.deepEqual(link.callsOf('allow-agent-landing'), [[{ projectId: 'p1', folderPath: '/work/fernwood', commit: COMMIT }]]);
  assert.ok(!screen.hints().some((hint) => hint.label === 'let it land anyway' || hint.label === 'repository'));
});

test('a review that runs says so, and what is refused is said', async () => {
  const pending: ((value: unknown) => void)[] = [];
  const { screen, link } = await view({ 'ask-agent-review': () => new Promise((resolve) => pending.push(resolve)) });
  await screen.press('return');
  await answer(screen, true);
  assert.match(await screen.frame(), /Reviewing…/);
  assert.ok(!screen.hints().some((hint) => hint.label === 'ask for the review'));
  await screen.run(() => at(pending, 0)({ error: 'The CLI did not answer.' }));
  assert.equal(notice(screen), 'The CLI did not answer.');
  assert.equal(link.callsOf('ask-agent-review').length, 1);
});

test('a change that cannot be read says why, and nothing can be asked; an unknown CLI keeps its id', async () => {
  const { screen } = await view({ 'preview-agent-review': { error: 'There is nothing to review.' }, 'get-agent-reviews': [] });
  assert.match(await screen.frame(), /There is nothing to review\./);
  assert.ok(!screen.hints().some((hint) => hint.label === 'ask for the review' || hint.label === 'CLI'));
  await screen.press('escape');
  assert.equal(screen.place().viewId, 'agents.review');
  const other = await view({ 'preview-agent-review': preview({ cli: 'gemini', landing: null }) });
  assert.match(await other.screen.frame(), /CLI: gemini/);
  const reading = await view({ 'preview-agent-review': () => new Promise(() => undefined), 'get-agent-reviews': () => new Promise(() => undefined) });
  assert.match(await reading.screen.frame(), /Reading the change…/);
});

test('a verdict with issues can be saved as a trial of an agent, from before the reviewed commit', async () => {
  const { screen, link } = await view({ 'draft-agent-trial': { title: 'Two problems.' } });
  await screen.press('t');
  assert.equal(titleOfDialog(screen), TRIAL_WORDS.saveAsHead);
  await answer(screen, 'a1');
  assert.deepEqual(link.callsOf('draft-agent-trial'), [[{ projectId: 'p1', folder: '/work/fernwood', head: 'b'.repeat(40), title: 'Two problems.' }]]);
  assert.equal(screen.place().viewId, 'agents.page');
});

test('with more verdicts with issues it asks which, and with none it offers no trial', async () => {
  const { screen, link } = await view({ 'get-agent-reviews': [verdict(), verdict({ id: 'r3', commit: 'c'.repeat(40) })], 'draft-agent-trial': { title: 'x' } });
  await screen.press('t');
  assert.equal(titleOfDialog(screen), 'Which verdict?');
  await answer(screen, null);
  await screen.press('t');
  await answer(screen, 'r3');
  assert.equal(titleOfDialog(screen), TRIAL_WORDS.saveAsHead);
  await answer(screen, null);
  assert.equal(link.callsOf('draft-agent-trial').length, 0);
  const passed = await view({ 'get-agent-reviews': [verdict({ verdict: 'pass' })] });
  assert.ok(!passed.screen.hints().some((hint) => hint.label === 'save as a trial'));
});

test('with no agent that can review, it says where to make one', async () => {
  const { screen } = await view({}, { 'get-agent-profiles': [row({ approved: false })] });
  assert.match(await screen.frame(), /No agent can review yet/);
});

test('a commit the user passed over says "by you" once', async () => {
  const { screen } = await view({ 'get-agent-reviews': [verdict({ verdict: 'override', profileName: 'You', stale: false, summary: '', findings: [] })] });
  assert.match(await screen.frame(), /passed over by you · bbbbbbbb/);
});

test('the review says that its CLI cannot start', async () => {
  const { screen } = await view({ 'check-installation-part': { id: 'codex', label: 'Codex', state: 'fix', text: 'Not found.' } });
  assert.match(await screen.frame(), /Codex: Not found\./);
});

test('the title of that trial keeps the joiners of its emoji', async () => {
  const family = '\u{1F468}\u200D\u{1F469}\u200D\u{1F467}';
  const verdicts = [verdict({ summary: `Mind ${family}` })];
  const { screen, link } = await view({ 'get-agent-reviews': verdicts, 'draft-agent-trial': { title: 'x' } });
  await screen.press('t');
  await answer(screen, 'a1');
  assert.deepEqual(link.callsOf('draft-agent-trial'), [[{ projectId: 'p1', folder: '/work/fernwood', head: 'b'.repeat(40), title: `Mind ${family}` }]]);
});
