// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Coverage and the code graph settings.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { folder, select, showTab, status, tools } from './screen';

const covered = {
  'knowledge-query': tools({ index_status: { not_indexed: { dirs: ['.cache'], dirs_count: 1 } } }),
  'knowledge-modules': { modules: [{ path: '/work/demo/lib', rel: 'lib', kind: 'clone', state: 'out' }] },
  'attach-project-folder': {},
  'knowledge-delete-inner-graph': {},
  'read-project-file': {},
};
const inner = status({ folders: [folder({ inner: [{ name: 'deep', path: '/work/demo/deep', rel: 'deep' }] })] });

test('coverage: attach a repository left out, delete a graph inside, see the ignore rules', async () => {
  const screen = await showTab('coverage', covered, inner);
  assert.match(await screen.frame(), /Repositories inside/);
  // The cursor starts on the first row there is something to do with, past the titles and their sentences.
  assert.match(await screen.frame(), /› +deep/);
  await select(screen, 'deep');
  await screen.press('return', 'd', 'n', 'd', 'y');
  assert.deepEqual(screen.link.callsOf('knowledge-delete-inner-graph'), [['p1', '/work/demo', 'deep']]);
  await select(screen, 'lib');
  // "d" deletes a graph inside, and nothing else.
  await screen.press('d');
  assert.equal(screen.hosts.dialogs.asked.get().length, 0);
  await screen.press('return');
  assert.deepEqual(screen.link.callsOf('attach-project-folder'), [['p1', { path: '/work/demo/lib', mode: 'in-place' }]]);
  await screen.press('o');
  assert.deepEqual(screen.place(), { viewId: 'files.editor', target: { projectId: 'p1', folder: '/work/demo', focusOn: { path: '.cbmignore' } } });
  await screen.destroy();
});

const asked = {
  'knowledge-query': tools({
    index_status: { parse_partial: { files: [{ path: 'db/a.sql', error_ranges: '12-40' }], count: 1 } },
    check_index_coverage: { paths: [{ path: 'src/a.ts', status: 'indexed' }] },
  }),
  'knowledge-modules': { error: 'cannot list the folder' },
};

test('coverage: files are checked, a gap opens at its line, and a list that fails says why', async () => {
  const screen = await showTab('coverage', asked);
  assert.match(await screen.frame(), /cannot list the folder/);
  await screen.press('/', 'return');
  assert.equal(screen.link.callsOf('knowledge-query').length, 1);
  await screen.press('/');
  await screen.type('src/a.ts');
  await screen.press('return');
  assert.match(await screen.frame(), /src\/a\.ts +indexed/);
  await select(screen, 'db/a.sql');
  await screen.press('return');
  assert.deepEqual(screen.place(), { viewId: 'files.editor', target: { projectId: 'p1', folder: '/work/demo', focusOn: { path: 'db/a.sql', line: '12' } } });
  await screen.destroy();
});

test('a check that fails says why, and an engine that lists no repositories shows none', async () => {
  const failing = (args: { paths?: string[] }) => {
    if (args.paths) throw new Error('not indexed yet');
    return {};
  };
  const screen = await showTab('coverage', { 'knowledge-query': tools({ index_status: {}, check_index_coverage: failing }), 'knowledge-modules': {} });
  await screen.press('/');
  await screen.type('a.ts');
  await screen.press('return');
  assert.match(await screen.frame(), /not indexed yet/);
  assert.doesNotMatch(await screen.frame(), /Repositories inside/);
  await screen.destroy();
});

test('coverage that cannot be read says why', async () => {
  const screen = await showTab('coverage', { 'knowledge-query': { error: 'no index' }, 'knowledge-modules': {} });
  assert.match(await screen.frame(), /no index/);
  await screen.destroy();
});

const folders = status({ folders: [folder({ path: '/work/proj', mode: 'project' }), folder(), folder({ path: '/work/web', indexed: false, name: null })] });
const done = { 'set-knowledge-settings': {}, 'knowledge-index': {}, 'knowledge-index-all': {}, 'knowledge-delete-index': {}, 'knowledge-link-cross-repo': {}, 'read-project-file': {} };

test('the settings: a switch saves, a list is picked from', async () => {
  const screen = await showTab('settings', done, folders);
  assert.match(await screen.frame(), /› +Use the code graph/);
  await select(screen, 'Use the code graph');
  await screen.press('return');
  await select(screen, 'How much to read');
  await screen.press('return', 'escape', 'return', 'down', 'return');
  assert.deepEqual(
    screen.link.callsOf('set-knowledge-settings').map((params) => params[1]),
    [{ enabled: false }, { mode: 'moderate' }],
  );
  await screen.destroy();
});

test('the folders: index, ignore rules, delete a graph, link', async () => {
  const screen = await showTab('settings', done, folders);
  await screen.press('i', 'd', 'o');
  await select(screen, 'Project folder');
  await screen.press('return', 'd', 'i');
  await select(screen, 'demo');
  await screen.press('d', 'n', 'd', 'y', 'o', 'l', 'shift+i');
  assert.deepEqual(screen.link.callsOf('knowledge-index'), [['p1', '/work/proj', {}]]);
  assert.deepEqual(screen.link.callsOf('knowledge-delete-index'), [['p1', '/work/demo']]);
  assert.equal(screen.link.callsOf('knowledge-link-cross-repo').length, 1);
  assert.deepEqual(screen.link.callsOf('knowledge-index-all'), [['p1', { mode: 'full' }]]);
  assert.match(await screen.frame(), /Claude Code: has it in its own config/);
  await screen.destroy();
});

test('one folder has nothing to link, and an engine that says no agents shows none', async () => {
  const screen = await showTab('settings', done, status({ agents: null }));
  assert.equal(
    screen.hints().some((hint) => hint.label === 'link now'),
    false,
  );
  assert.doesNotMatch(await screen.frame(), /Agents/);
  await screen.press('p');
  assert.equal(screen.place().viewId, 'knowledge.program');
  await screen.destroy();
});
