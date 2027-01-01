// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Claude plan files: their rows with the desktop's filters, groups and sorts, reading, editing, searching in the
// texts and adopting one.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { PLAN_LIST_DEFAULTS, type Plan } from '@axiboard/shared/plans-list-model';
import { VIEWS } from '../../src/views/plan/index';
import { askPlanChoices, filterSummary } from '../../src/views/plan/plans-menu';
import { choicesOf, emptyPlansText, PLAN_LIST, planKey, planListRow, planRows, storedChoices, type PlanChoices, type PlanShown } from '../../src/views/plan/plans-model';
import { SEARCH_PAUSE_MS } from '../../src/views/plan/use-plans';
import { createFakeLink, type Answers, type FakeLinkOptions } from '../support/fake-link';
import { fakeShell } from '../support/shell-fake';
import { at, viewIn } from './support/pick';
import { answer, notice, pause, titleOfDialog } from './screen';
import { renderView } from './support/screens';

const NOW = Date.parse('2026-12-20T12:00:00Z');
const plans: Plan[] = [
  { filename: 'a.md', title: 'Ship it', modified: '2026-12-20T10:00:00Z', created: '2026-12-01T00:00:00Z', projectId: 'p1', projectName: 'Web', projectPath: '/r/p1', sessionId: 's1' },
  { filename: 'b.md', title: '', modified: '2026-11-01T00:00:00Z', dir: '/other/plans' },
];
const base: PlanChoices = { ...PLAN_LIST_DEFAULTS, titles: false };
const shown = (choices: Partial<PlanChoices> = {}, more: Partial<PlanShown> = {}): PlanShown => ({ choices: { ...base, ...choices }, closed: new Set(), found: null, now: NOW, ...more });
const titles = (view: PlanShown): string[] => planRows(plans, view).map((row) => planListRow(row, view.choices, view.now).title);

test('plan files are grouped, filtered and sorted as on the desktop, and a group can be closed', () => {
  assert.deepEqual(titles(shown()), ['▾ Web (1)', 'Ship it', '▾ No project (1)', 'b.md']);
  assert.deepEqual(titles(shown({ group: 'none', sort: 'oldest' })), ['b.md', 'Ship it']);
  assert.deepEqual(titles(shown({}, { closed: new Set(['g:project:p1']) })), ['▸ Web (1)', '▾ No project (1)', 'b.md']);
  assert.deepEqual(titles(shown({ session: 'none', group: 'none' })), ['b.md']);
  assert.deepEqual(titles(shown({ group: 'none' }, { found: new Set(['/other/plans/b.md']) })), ['b.md']);
  assert.deepEqual(plans.map(planKey), ['a.md', '/other/plans/b.md']);
  const created = shown({ group: 'none', sort: 'created' });
  const rows = planRows(plans, created).map((row) => planListRow(row, created.choices, NOW));
  assert.match(at(rows, 0).detail ?? '', /^created .* · Web$/);
  assert.equal(at(rows, 0).indent, 0);
  assert.equal(
    at(
      planRows(plans, shown()).map((row) => planListRow(row, base, NOW)),
      1,
    ).indent,
    2,
  );
});

test('what is empty says why', () => {
  assert.equal(emptyPlansText([], shown()), 'No plans found in ~/.claude/plans/');
  assert.equal(emptyPlansText(plans, shown()), 'No plans match the search.');
  assert.equal(emptyPlansText(plans, shown({ date: 'today' })), 'No plan matches these filters.');
  assert.equal(emptyPlansText(plans, shown({ date: 'today' }, { found: new Set() })), 'No plan matches the search and these filters.');
});

test('the choices are kept, and a filter that names no plan any more goes', () => {
  const kept = storedChoices({ ...base, group: 'date', project: 'p1', titles: true });
  assert.equal(kept['plans.group'], 'date');
  assert.deepEqual(choicesOf(kept, plans), { ...base, group: 'date', project: 'p1', titles: true });
  assert.equal(choicesOf(kept, []).project, 'all');
  assert.deepEqual(choicesOf({ 'plans.group': 3 }, plans), base);
  assert.equal(PLAN_LIST.read(3), undefined);
  assert.equal(PLAN_LIST.read({ 'plans.sort': 'title' })?.['plans.sort'], 'title');
});

test('the filters that are on are said, and one choice at a time is asked', async () => {
  assert.equal(filterSummary(plans, base), '');
  assert.equal(filterSummary(plans, { ...base, project: 'p1', date: 'today' }), 'Filters · 2: Project: Web · Today');
  assert.match(filterSummary(plans, { ...base, folder: '/gone' }), /Folder: \/gone/);
  const ask = (replies: unknown[]) => askPlanChoices(fakeShell({}, replies).dialogs, plans, { ...base, date: 'week' });
  assert.equal(await ask([]), null);
  assert.equal(await ask(['sort']), null);
  assert.equal((await ask(['sort', 'title']))?.sort, 'title');
  assert.equal((await ask(['clear']))?.date, 'all');
});

const project = (id: string) => ({ id, name: 'Web', root: '/r/p1', status: 'active', snoozedUntil: null, defaultCwd: null, folders: [], tracks: [], schedules: [], sessions: [] });
const readPlan = (filename: unknown) => ({ content: '# Plan text', filePath: `/h/.claude/plans/${String(filename)}` });

async function open(answers: Answers = {}, options: FakeLinkOptions = {}) {
  const link = createFakeLink({ 'get-plans': plans, 'get-project-tree': { projects: [project('p1')] }, 'adopt-plan': { ok: true, phases: 1 }, search: [], ...answers }, { computer: { 'read-plan': readPlan }, ...options });
  const screen = await renderView(viewIn(VIEWS, 'plan.plans'), {}, link, { width: 100, height: 30 });
  return { link, screen };
}

test('a plan is read, edited in the editor of the computer files and adopted', async () => {
  const { link, screen } = await open();
  await screen.press('down', 'return');
  assert.match(await screen.frame(), /\/h\/\.claude\/plans\/a\.md[\s\S]*Plan text/);
  assert.deepEqual(link.callsOf('read-plan')[0], ['a.md', undefined]);
  await screen.press('y');
  assert.match(notice(screen) ?? '', /clipboard|cannot copy/);
  await screen.press('shift+y');
  // What a session writes meanwhile is read again.
  const reads = link.callsOf('read-plan').length;
  await screen.run(() => link.emit('file-changed', '/h/.claude/plans/a.md'));
  assert.equal(link.callsOf('read-plan').length, reads + 1);
  await screen.press('a', 'escape');
  await screen.press('escape', 'e');
  assert.deepEqual(screen.place(), { viewId: 'files.listed-editor', target: { focusOn: { filePath: '/h/.claude/plans/a.md', panel: '1' } } });
  await screen.press('a');
  await answer(screen, 'p1');
  assert.equal(titleOfDialog(screen), 'Adopted into Web');
  await answer(screen, true);
  assert.deepEqual(link.callsOf('adopt-plan'), [['p1', 'a.md']]);
  assert.deepEqual(screen.place(), { viewId: 'plan.plan', target: { projectId: 'p1' } });
  link.answer('adopt-plan', { ok: true });
  await screen.press('down', 'down', 'a');
  await answer(screen, 'p1');
  await answer(screen, false);
  assert.deepEqual(link.callsOf('adopt-plan').at(-1), ['p1', 'b.md', { dir: '/other/plans' }]);
  await screen.destroy();
});

test('with no plan at all the list says where they would be', async () => {
  const { screen } = await open({ 'get-plans': [] });
  assert.match(await screen.frame(), /No plans found in ~\/\.claude\/plans\//);
  assert.ok(!screen.hints().some((hint) => hint.label === 'edit'));
  await screen.destroy();
});

test('a plan that cannot be read says so, and an engine that cannot adopt does not offer it', async () => {
  const { link, screen } = await open({}, { computer: { 'read-plan': { content: '', filePath: '' } }, missing: ['adopt-plan'] });
  await screen.press('down', 'e');
  assert.match(await screen.frame(), /Could not read the plan/);
  await screen.press('return');
  assert.match(await screen.frame(), /Could not read the plan/);
  await screen.press('escape', 'a');
  assert.equal(link.callsOf('adopt-plan').length, 0);
  await screen.destroy();
});

test('a group is closed and opened, the view is chosen and its filters cleared', async () => {
  const { screen } = await open();
  await screen.press('return');
  assert.ok(!(await screen.frame()).includes('Ship it'));
  await screen.press('return');
  assert.ok((await screen.frame()).includes('Ship it'));
  await screen.press('v');
  await answer(screen, 'session');
  await answer(screen, 'none');
  assert.match(await screen.frame(), /Filters · 1: No session found/);
  await screen.press('v');
  await answer(screen, null);
  await screen.press('shift+v');
  assert.ok(!(await screen.frame()).includes('Filters ·'));
  await screen.destroy();
});

test('the search looks in the texts or the titles, and ends', async () => {
  const { link, screen } = await open({ search: [{ id: '/other/plans/b.md' }, {}] });
  await screen.press('f');
  await screen.type('zoom');
  await pause(screen, SEARCH_PAUSE_MS * 2);
  assert.deepEqual(link.callsOf('search').at(-1), ['plan', 'zoom', false]);
  assert.ok(!(await screen.frame()).includes('Ship it'));
  await screen.press('return');
  assert.match(await screen.frame(), /Search: "zoom" in texts/);
  await screen.press('f', 'tab');
  await pause(screen, SEARCH_PAUSE_MS * 2);
  assert.deepEqual(link.callsOf('search').at(-1), ['plan', 'zoom', true]);
  await screen.press('return');
  assert.match(await screen.frame(), /Search: "zoom" in titles/);
  await screen.press('escape');
  assert.ok((await screen.frame()).includes('Ship it'));
  link.answer('search', () => Promise.reject(new Error('busy')));
  await screen.press('f');
  await screen.type('x');
  await pause(screen, SEARCH_PAUSE_MS * 2);
  await screen.press('escape');
  link.answer('search', null);
  await screen.press('f');
  await screen.type('y');
  await pause(screen, SEARCH_PAUSE_MS * 2);
  assert.match(await screen.frame(), /No plans match the search/);
  // An answer that comes after the search ended is dropped.
  const late = Promise.withResolvers<unknown>();
  link.answer('search', () => late.promise);
  await screen.type('z');
  await pause(screen, SEARCH_PAUSE_MS * 2);
  await screen.press('escape');
  await screen.run(() => late.resolve([]));
  assert.ok((await screen.frame()).includes('Ship it'));
  await screen.destroy();
});
