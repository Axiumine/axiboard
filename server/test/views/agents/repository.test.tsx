// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The agents and squads of a repository: how each is beside the user's own, every text whole before an import, every file
// before a write, and what a yes sends.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { RepositoryAgents, RepositoryItem } from '@axiboard/shared/agents-repository';
import { lookPage, sharePage } from '../../../src/views/agents/repository';
import type { Rendered } from '../../support/render-view';
import { answer, notice, titleOfDialog } from '../screen';
import { engine, open, type Computer } from './fixtures';

const item = (over: Partial<RepositoryItem>): RepositoryItem => ({ what: 'agent', id: 'x', name: 'x', state: 'new', reason: '', here: null, ...over });
const here = (id: string, name: string, approved = true) => ({ id, name, approved });

const ITEMS: RepositoryItem[] = [
  item({ id: 'reviewer', name: 'Reviewer', state: 'another', here: here('a1', 'Mine') }),
  item({ id: 'analyst', name: 'Analyst', state: 'changedBoth', here: here('a2', 'Analyst') }),
  item({ what: 'squad', id: 'ui', name: 'Screens', state: 'gone', here: here('s1', 'Screens') }),
  item({ id: 'waiting', name: 'Waiting', state: 'same', here: here('a3', 'Waiting', false) }),
  item({ id: 'broken', name: 'Broken', state: 'unreadable', reason: 'Too large.' }),
];
const REPOSITORY: RepositoryAgents = { repository: 'r1', name: 'app', folder: '/work/app', branch: 'main', projectIds: ['p1'], items: ITEMS, problem: '' };
const DOCS: RepositoryAgents = { repository: 'r2', name: 'docs', folder: '/work/docs', branch: '', projectIds: [], items: [], problem: 'Its team folder is a link.' };

async function page(id: string, focusOn: Record<string, string>, computer: Computer = {}) {
  const link = engine({ 'get-repository-agents': [REPOSITORY, DOCS], ...computer });
  const screen = await open(id, { focusOn }, link);
  return { link, screen };
}

/** With another place on top, a key that closes the page brings the first one back. */
async function closes(screen: Rendered): Promise<void> {
  const mine = screen.place().viewId;
  await screen.run(() => screen.hosts.navigation.navigation.open('sessions.list', {}));
  await screen.press('escape');
  assert.equal(screen.place().viewId, mine);
}

test('the list says how each one is, and a row opens what can be done with it', async () => {
  const { screen, link } = await page('agents.settings', { tab: 'repositories' }, { 'stop-following-repository': { ok: true } });
  const frame = await screen.frame();
  for (const words of [
    /They do nothing until you import them\./,
    /5 agents and squads in 2 repositories\./,
    /\/work\/app, on main/,
    /Its team folder is a link\./,
    /You have another agent with this name: Mine/,
    /Changed on both sides/,
    /No longer in this folder/,
    /Waits for your approval/,
    /It cannot be read\. Too large\./,
  ])
    assert.match(frame, words);
  await screen.press('l');
  assert.deepEqual(screen.place(), { viewId: 'agents.look', target: { focusOn: { repository: 'r1', from: 'app', what: 'agent', id: 'reviewer', name: 'Reviewer', mine: 'Mine' } } });
  await screen.press('down', 'w');
  assert.deepEqual(screen.place(), { viewId: 'agents.share', target: { focusOn: { what: 'agent', id: 'a2', name: 'Analyst', repository: 'r1' } } });
  await screen.press('return');
  await answer(screen, 'look');
  assert.equal(screen.place().target.focusOn?.['mine'], '');
  await screen.press('down', 'return');
  assert.equal(titleOfDialog(screen), 'Screens');
  await answer(screen, 'stop');
  assert.deepEqual(link.callsOf('stop-following-repository'), [['squad', 's1']]);
  assert.equal(notice(screen), 'Screens no longer follows app. It stays here as it is.');
  await screen.press('down', 'o');
  assert.deepEqual(screen.place(), { viewId: 'agents.page', target: { focusOn: { id: 'a3', tab: 'overview' } } });
  await screen.press('return');
  await answer(screen, null);
  await screen.press('down', 'return');
  assert.equal(titleOfDialog(screen), undefined);
  const reads = link.callsOf('get-repository-agents').length;
  await screen.press('r');
  assert.equal(link.callsOf('get-repository-agents').length, reads + 1);
});

test('with none it says how to begin, and what cannot be read is said', async () => {
  const none = await page('agents.settings', { tab: 'repositories' }, { 'get-repository-agents': [] });
  assert.match(await none.screen.frame(), /None of your repositories has such a folder/);
  const failed = await page('agents.settings', { tab: 'repositories' }, { 'get-repository-agents': { error: 'Disk.' } });
  assert.match(await failed.screen.frame(), /The repositories could not be read\. Disk\./);
});

test('the page of the settings says its section, so that coming back finds it', async () => {
  const { screen } = await page('agents.settings', { tab: 'agents' }, { 'get-agent-profiles': [], 'get-changed-agents': [] });
  await screen.press(']');
  assert.deepEqual(screen.place().target, { focusOn: { tab: 'repositories' } });
});

const look = (replace: boolean) => ({
  token: replace ? 't2' : 't1',
  folder: '/work/app',
  branch: 'main',
  items: [
    {
      what: 'agent',
      id: 'reviewer',
      name: 'Reviewer',
      status: replace ? 'replaces' : 'new',
      warnings: ['Runs commands'],
      notes: ['It comes not approved.'],
      files: [{ path: 'agent.md', text: 'one\ntwo\u001b[31m\n' }],
      before: replace
        ? [
            { path: 'agent.md', text: 'one\nold\n' },
            { path: 'extra.md', text: 'x' },
          ]
        : [],
    },
  ],
});

const LOOK = { repository: 'r1', from: 'app', what: 'agent', id: 'reviewer', name: 'Reviewer', mine: 'Mine' };

test('a look shows every text before the import of what was shown, which waits for approval', async () => {
  const { screen, link } = await page('agents.look', LOOK, { 'look-at-repository-item': (...asked: unknown[]) => look(asked[3] === true), 'import-repository-item': { id: 'made', agents: 1, squads: 0 } });
  const first = await screen.frame();
  for (const words of [/Reviewer, from app/, /The name of a repository does not say who wrote these texts/, /\[ \] Replace mine \(m\)/, /1 new/, /Runs commands/, /It comes not approved\./, /── agent\.md \(new\)/, /two/, /Once approved, it works in all your projects/]) assert.match(first, words);
  assert.doesNotMatch(first, /\[31m/);
  await screen.press('m');
  const second = await screen.frame();
  for (const words of [/\[x\] Replace mine/, /── agent\.md \(changed\)/, /- old/, /\+ two/, /Here, and not in the repository/, /extra\.md/]) assert.match(second, words);
  assert.deepEqual(link.callsOf('look-at-repository-item'), [
    ['r1', 'agent', 'reviewer', false],
    ['r1', 'agent', 'reviewer', true],
  ]);
  await screen.press('left', 'return');
  assert.deepEqual(link.callsOf('import-repository-item'), [['t2']]);
  assert.equal(notice(screen), 'Imported 1 agent.');
  assert.deepEqual(screen.place(), { viewId: 'agents.page', target: { focusOn: { id: 'made', tab: 'overview' } } });
});

test('a refused import is looked at again, and a squad opens no page of an agent', async () => {
  const refused = await page('agents.look', { ...LOOK, mine: '' }, { 'look-at-repository-item': look(false), 'import-repository-item': { error: 'It changed.' } });
  await refused.screen.press('left', 'return');
  assert.equal(notice(refused.screen), 'It changed.');
  assert.equal(refused.link.callsOf('look-at-repository-item').length, 2);
  await closes(refused.screen);
  const squad = await page('agents.look', { repository: 'r1', from: 'app', what: 'squad', id: 'reviewer', name: 'Reviewer' }, { 'look-at-repository-item': look(false), 'import-repository-item': { id: 's', agents: 0, squads: 1 } });
  assert.match(await squad.screen.frame(), /A squad works in all your projects as soon as it is imported/);
  await squad.screen.press('left', 'return');
  assert.notEqual(squad.screen.place().viewId, 'agents.page');
});

/** Answers `first` once, and then that it cannot be read. */
function once(first: unknown): () => unknown {
  let reads = 0;
  return () => {
    reads += 1;
    return reads === 1 ? first : { error: 'No such repository.' };
  };
}

test('what a refused import was shown for is not offered again when it cannot be read again', async () => {
  const { screen } = await page('agents.look', { ...LOOK, mine: '' }, { 'look-at-repository-item': once(look(false)), 'import-repository-item': { error: 'It changed.' } });
  await screen.press('left', 'return');
  const frame = await screen.frame();
  assert.match(frame, /No such repository\./);
  assert.doesNotMatch(frame, /Import|agent\.md/);
  await closes(screen);
});

test('a look that cannot be made says why, and escape leaves it', async () => {
  const { screen } = await page('agents.look', LOOK, { 'look-at-repository-item': { error: 'Gone.' } });
  assert.match(await screen.frame(), /Gone\./);
  await closes(screen);
});

const PREVIEW = {
  token: 'w1',
  folder: '/work/app',
  branch: 'main',
  files: [{ path: '.axiboard-team/agents/analyst.md', text: 'new text', before: null }],
  removed: ['.axiboard-team/old.md'],
  stops: [],
  warnings: [{ file: 'analyst.md', what: 'email address', count: 1 }],
  notes: ['The memory stays here.'],
};
test('a long line of a file goes on set in as it began, never where a line of the page does', async () => {
  const shown = look(false);
  const text = 'word '.repeat(60).trim();
  const long = { ...shown, items: shown.items.map((one) => ({ ...one, files: [{ path: 'agent.md', text }] })) };
  const { screen } = await page('agents.look', LOOK, { 'look-at-repository-item': long });
  const rows = (await screen.frame()).split('\n').filter((row) => row.includes('word word'));
  assert.ok(rows.length > 1);
  assert.equal(new Set(rows.map((row) => row.indexOf('word'))).size, 1);
});

const SHARE = { what: 'agent', id: 'a2', name: 'Analyst' };
const WRITTEN = { ok: true, folder: '/work/app', files: 2, projectId: 'p1' };

test('a write shows every file and where it goes, and then opens the changes there', async () => {
  const { screen, link } = await page('agents.share', { ...SHARE, repository: 'r1' }, { 'preview-repository-write': PREVIEW, 'write-repository-files': WRITTEN });
  const frame = await screen.frame();
  for (const words of [/Share Analyst in a repository/, /app: \/work\/app, on main/, /Nothing is staged, committed or pushed/, /1 new · 1 removed/, /email address \(1\)/, /The memory stays here\./, /── \.axiboard-team\/agents\/analyst\.md \(new\)/, /new text/, /Taken out of the repository/]) assert.match(frame, words);
  await screen.press('left', 'return');
  assert.deepEqual(link.callsOf('write-repository-files'), [['w1']]);
  assert.match(await screen.frame(), /2 files changed in \/work\/app\./);
  await screen.press('return');
  assert.deepEqual(screen.place(), { viewId: 'git.changes', target: { projectId: 'p1', folder: '/work/app' } });
});

test('what stops a write is listed, with no yes', async () => {
  const stopped = { ...PREVIEW, token: null, stops: [{ file: 'analyst.md', what: 'secret', count: 2 }] };
  const { screen, link } = await page('agents.share', { ...SHARE, what: 'squad', repository: 'r1' }, { 'preview-repository-write': stopped });
  const frame = await screen.frame();
  assert.match(frame, /Nothing can be written: take out what is listed here first\./);
  assert.match(frame, /What stops it/);
  assert.match(frame, /analyst\.md: secret \(2\)/);
  await screen.press('left', 'return');
  assert.deepEqual(link.callsOf('write-repository-files'), []);
  await closes(screen);
});

test('a refused write is read again; one that changes no file has no changes to open', async () => {
  const refused = await page('agents.share', { ...SHARE, repository: 'r1' }, { 'preview-repository-write': PREVIEW, 'write-repository-files': { error: 'Changed meanwhile.' } });
  await refused.screen.press('left', 'return');
  assert.equal(notice(refused.screen), 'Changed meanwhile.');
  assert.equal(refused.link.callsOf('preview-repository-write').length, 2);
  await closes(refused.screen);
  const same = await page('agents.share', { ...SHARE, repository: 'r1' }, { 'preview-repository-write': PREVIEW, 'write-repository-files': { ...WRITTEN, files: 0 } });
  await same.screen.press('left', 'return');
  const frame = await same.screen.frame();
  assert.match(frame, /No file changed/);
  assert.doesNotMatch(frame, /Open Changes/);
  await same.screen.press('return');
  assert.equal(same.screen.place().viewId, 'agents.share');
  await closes(same.screen);
});

test('a write that was refused is not offered again when the preview cannot be made again', async () => {
  const { screen } = await page('agents.share', { ...SHARE, repository: 'r1' }, { 'preview-repository-write': once(PREVIEW), 'write-repository-files': { error: 'Changed meanwhile.' } });
  await screen.press('left', 'return');
  const frame = await screen.frame();
  assert.match(frame, /No such repository\./);
  assert.doesNotMatch(frame, /Write|new text/);
  await closes(screen);
});

test('with several repositories and none that has it, the user picks one', async () => {
  const { screen, link } = await page('agents.share', { ...SHARE, id: 'zz' }, { 'preview-repository-write': PREVIEW });
  assert.match(await screen.frame(), /Choose a repository… \(c\)/);
  await screen.press('c');
  await answer(screen, 'r2');
  assert.match(await screen.frame(), /Its team folder is a link\./);
  await screen.press('c');
  await answer(screen, null);
  await screen.press('c');
  await answer(screen, 'r1');
  assert.match(await screen.frame(), /app: \/work\/app, on main/);
  assert.deepEqual(link.callsOf('preview-repository-write'), [['r1', 'agent', 'zz']]);
});

test('the one that has it already is chosen; with none there is nowhere to write', async () => {
  const followed = await page('agents.share', SHARE, { 'preview-repository-write': { error: 'A secret.' } });
  assert.match(await followed.screen.frame(), /A secret\./);
  const none = await page('agents.share', SHARE, { 'get-repository-agents': [] });
  assert.match(await none.screen.frame(), /None of your projects has a folder to write in/);
  await closes(none.screen);
  const failed = await page('agents.share', SHARE, { 'get-repository-agents': { error: 'Disk.' } });
  assert.match(await failed.screen.frame(), /Disk\./);
});

test('with one repository alone it is the one, and a page asked for nothing shows nothing', async () => {
  const one = await page('agents.share', { ...SHARE, id: 'zz' }, { 'get-repository-agents': [REPOSITORY], 'preview-repository-write': PREVIEW });
  assert.match(await one.screen.frame(), /app: \/work\/app, on main/);
  const link = engine({ 'get-repository-agents': [], 'look-at-repository-item': { error: 'Not one of the list.' } });
  const look = await open('agents.look', {}, link);
  assert.match(await look.frame(), /Not one of the list\./);
  const share = await open('agents.share', {}, link);
  assert.match(await share.frame(), /None of your projects has a folder to write in/);
});

test('a difference that cannot be drawn, or is too long to mark, shows the texts whole', () => {
  const brought = (text: string, before: string) => ({ token: 't', folder: '/r', branch: '', items: [{ what: 'agent' as const, id: 'a', name: 'A', status: 'replaces' as const, warnings: [], notes: [], files: [{ path: 'p', text }], before: [{ path: 'p', text: before }] }] });
  assert.match(lookPage(brought('a\r\n', 'a\n'), { what: 'agent', mine: '', replace: false }), /differ only in line ends[^\n]*\n {2}a/);
  const many = (letter: string): string => Array.from({ length: 1000 }, (_, at) => `${letter}${at}`).join('\n');
  const long = lookPage(brought(many('b'), many('a')), { what: 'agent', mine: '', replace: false });
  assert.match(long, /Too many changes to mark[^\n]*\n {2}b0\n/);
  assert.match(long, /As it is now:\n {2}a0\n/);
  const forged = sharePage('app', { ...PREVIEW, files: [{ path: 'p', text: 'What stops it\n── q (new)', before: null }], warnings: [], notes: [], removed: [] });
  assert.match(forged, /\n {2}What stops it\n {2}── q \(new\)/);
});
