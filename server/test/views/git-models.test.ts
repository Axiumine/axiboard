// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the Git views compute with no screen: the graph's characters, the rows, the settings, the comparisons.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { computeGitGraphLayout } from '@axiboard/shared/git-graph-layout';
import type { RepoRow } from '@axiboard/shared/git-multi-history';
import type { Dialogs } from '../../src/ui/contract';
import { branchText, changeRows, listRowOf } from '../../src/views/git/changes-rows';
import { pathsOf } from '../../src/views/git/changes-ops';
import { attempt, refused } from '../../src/views/git/failure';
import { GREY, graphCells, runs, type Marker } from '../../src/views/git/graph-chars';
import { comparison } from '../../src/views/git/graph-ticks';
import { unified } from '../../src/views/git/revision-diff';
import { globalFields, globalPatch, repoFields, repoPatch } from '../../src/views/git/settings-model';
import { prepared } from '../../src/views/git/runner';
import { change, commit, repository } from './git-fixtures';

const dialogs = (over: Partial<Dialogs>): Dialogs => ({ confirm: () => Promise.resolve(false), prompt: () => Promise.resolve(null), pick: () => Promise.resolve(null), notice: () => undefined, ...over });

const lines = (commits: { hash: string; parents: string[] }[], markers = new Map<string, Marker>()): string[] =>
  graphCells(computeGitGraphLayout(commits, 'date'), markers).map((cells) =>
    cells
      .map((cell) => cell.char)
      .join('')
      .trimEnd(),
  );

test('a merge leaves a lane to the side and joins it again', () => {
  const drawn = lines([
    { hash: 'm', parents: ['a', 'b'] },
    { hash: 'b', parents: ['r'] },
    { hash: 'a', parents: ['r'] },
    { hash: 'r', parents: [] },
  ]);
  assert.deepEqual(drawn, ['●─╮', '│ ●', '● │', '●─╯']);
});

test('lines cross, several meet in one commit, and one with a parent not loaded goes on', () => {
  const drawn = lines([
    { hash: 'x', parents: ['r'] },
    { hash: 'm', parents: ['a', 'b', 'c'] },
    { hash: 'a', parents: ['r'] },
    { hash: 'b', parents: ['missing'] },
    { hash: 'c', parents: ['r'] },
    { hash: 'r', parents: [] },
  ]);
  assert.equal(drawn.length, 6);
  assert.match(drawn.join('\n'), /[┼┬├┤┴]/);
  assert.match(drawn[5] ?? '', /●/);
});

test('the uncommitted changes and their line are grey, a stash has its own mark', () => {
  const rows = computeGitGraphLayout(
    [
      { hash: '#uncommitted', parents: ['a'] },
      { hash: 's', parents: ['a'] },
      { hash: 'a', parents: [] },
    ],
    'date',
  );
  const cells = graphCells(
    rows,
    new Map<string, Marker>([
      ['#uncommitted', 'uncommitted'],
      ['s', 'stash'],
    ]),
  );
  assert.deepEqual(cells.flat().at(0), { char: '○', color: GREY });
  assert.ok(cells.flat().some((cell) => cell.char === '◆'));
  assert.deepEqual(
    runs([
      { char: 'a', color: 1 },
      { char: 'b', color: 1 },
      { char: 'c', color: 2 },
    ]),
    [
      { text: 'ab', color: 1 },
      { text: 'c', color: 2 },
    ],
  );
  assert.deepEqual(graphCells([]), []);
});

test('the branch line says what there is', () => {
  assert.equal(branchText(repository({ ahead: 0, behind: 0, stats: { insertions: 0, deletions: 0 } })), 'main');
  assert.equal(branchText(repository({ branch: undefined, detached: true, head: undefined, stats: undefined })), 'detached at ? ↑1 ↓2');
  assert.equal(branchText(repository({ branch: undefined, ahead: null, behind: null, stats: undefined })), '');
});

test('the rows of a list and of a tree, with a fold', () => {
  const repo = repository({ changes: [change('a/b.ts', ' M'), change('z/', '??'), change('c.ts', 'UU')], untrackedFolded: true, label: 'project' });
  const flat = changeRows([repo], { tree: false, collapsed: new Set(), vcs: 'git' });
  assert.deepEqual(
    flat.map((row) => row.kind),
    ['repo', 'note', 'section', 'file', 'section', 'file', 'file'],
  );
  assert.equal(flat.map(listRowOf)[0]?.title, 'project');
  assert.equal(flat.map(listRowOf).at(-1)?.detail, 'folder');
  const tree = changeRows([repo], { tree: true, collapsed: new Set(['/work/app\nchanges\na/']), vcs: 'hg' });
  assert.equal(tree.filter((row) => row.kind === 'folder').map(listRowOf)[0]?.mark, '▸');
  assert.deepEqual(flat.map(pathsOf).slice(0, 2), [{ paths: null, stage: true }, null]);
});

test('the failure helpers say why', async () => {
  const notices: string[] = [];
  const fake = dialogs({
    notice: (text) => {
      notices.push(text);
    },
  });
  assert.equal(await attempt(fake, 'Title', () => Promise.resolve()), true);
  assert.equal(await attempt(fake, 'Title', () => Promise.reject(new Error('why'))), false);
  assert.deepEqual(notices, ['Title: why']);
  assert.equal(refused(1), 1);
  assert.equal(refused(null), null);
  assert.throws(() => refused({ error: 'x' }), /x/);
  assert.throws(() => refused({ ok: false }, 'otherwise'), /otherwise/);
});

test('an action asks its name and its yes, and is left without them', async () => {
  const asked = (name: string | null, yes: boolean): Dialogs => dialogs({ prompt: () => Promise.resolve(name), confirm: () => Promise.resolve(yes) });
  const action = { label: 'Make', actionId: 'createBranch', params: {}, prompt: { title: 'Name', key: 'name' }, confirm: 'Sure?' };
  assert.equal(await prepared(asked(null, true), action), null);
  assert.equal(await prepared(asked('  ', true), action), null);
  assert.equal(await prepared(asked('x', false), action), null);
  assert.deepEqual((await prepared(asked(' x ', true), action))?.params, { name: 'x' });
  assert.equal((await prepared(asked(null, true), { label: 'Do', actionId: 'a', params: {} })) !== null, true);
});

test('the rows compared, or why not', () => {
  const row = (hash: string, folder = '/f'): RepoRow => ({ ...commit(hash, []), hash, sha: hash, shortHash: hash, folder, kind: 'commit' });
  const history = [row('b'), row('a')];
  const why = (rows: RepoRow[]): string => comparison(history, rows).why;
  assert.match(why([row('a')]), /Select two/);
  assert.match(why([row('a'), row('b'), row('c'), row('d'), row('e')]), /up to 4/);
  assert.match(why([row('a'), row('b', '/g')]), /one repository/);
  const { opened } = comparison(history, [row('b'), row('a')]);
  assert.deepEqual(opened?.kind === 'compare' ? opened.commits.map((compared) => compared.hash) : [], ['a', 'b']);
});

test('the two versions of a file as a diff', () => {
  assert.equal(unified('f', 'a\n', 'a\n'), '');
  assert.match(unified('f', 'a\n', 'b\n'), /^--- a\/f\n\+\+\+ b\/f\n@@ /);
  const huge = Array.from({ length: 2000 }, (_, i) => `a${i}`).join('\n');
  assert.match(unified('f', huge, huge.replaceAll('a', 'b')), /Too many changes/);
});

test('the fields of the repository settings and what they save', () => {
  const config = { issueLinking: { regex: 'a', url: 'b' }, fetchAvatars: false, onLoadShowSpecificBranches: ['x'] };
  assert.equal(repoFields(config).find((field) => field.id === 'fetchAvatars')?.value, 'off');
  assert.equal(repoFields({ fetchAvatars: true }).find((field) => field.id === 'fetchAvatars')?.value, 'on');
  assert.equal(repoFields({}).find((field) => field.id === 'fetchAvatars')?.value, 'inherit');
  assert.deepEqual(repoPatch(config, { showTags: false, commitsOrder: 'topo', fetchAvatars: 'on', branches: ' y , ,z ', customDisplayName: '  ' }), { showTags: false, commitsOrder: 'topo', fetchAvatars: true, onLoadShowSpecificBranches: ['y', 'z'], customDisplayName: null });
  assert.deepEqual(repoPatch({ customDisplayName: 'n' }, { customDisplayName: ' ', fetchAvatars: 'inherit' }), { customDisplayName: null });
  assert.deepEqual(repoPatch(config, { issueRegex: '', issueUrl: '' }), { issueLinking: null });
  assert.deepEqual(repoPatch(config, { issueGlobally: true }), { issueLinking: { regex: 'a', url: 'b', useGlobally: true } });
  assert.deepEqual(repoPatch(config, {}), {});
});

test('the fields of the global preferences and what they save', () => {
  const prefs = { columnVisibility: { date: true }, commitDetailsView: { location: 'inline' }, initialLoad: 50, graphColours: ['#000000'] };
  assert.equal(globalFields({}).find((field) => field.id === 'graphColours')?.value, '');
  const patch = globalPatch(prefs, { 'column.date': false, 'column.author': false, location: 'docked', autoCenter: false, graphColours: '#111111\n#222222', initialLoad: 'many', loadMore: '7', dateType: 'commit', advanced: '{"a":1}' });
  assert.deepEqual(patch, { columnVisibility: { date: false, author: false }, commitDetailsView: { location: 'docked', autoCenter: false }, graphColours: ['#111111', '#222222'], initialLoad: 300, loadMore: 7, dateType: 'commit', a: 1 });
  assert.deepEqual(globalPatch(prefs, { graphColours: ' ', advanced: ' ' }), {});
  assert.throws(() => globalPatch(prefs, { advanced: '{' }), SyntaxError);
});
