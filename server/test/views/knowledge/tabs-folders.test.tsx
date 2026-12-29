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
  await screen.press('d', 'return');
  await select(screen, 'deep');
  await screen.press('return', 'd', 'n', 'd', 'y');
  assert.deepEqual(screen.link.callsOf('knowledge-delete-inner-graph'), [['p1', '/work/demo', 'deep']]);
  await select(screen, 'lib');
  await screen.press('return');
  assert.deepEqual(screen.link.callsOf('attach-project-folder'), [['p1', { path: '/work/demo/lib', mode: 'in-place' }]]);
  await screen.press('o');
  assert.match(await screen.frame(), /\.cbmignore/);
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
  await screen.press('return');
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
  await screen.destroy();
});
