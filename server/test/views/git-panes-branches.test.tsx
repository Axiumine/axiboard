// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The panes of the Git views on answers that leave things out, each drawn on its own.
import assert from 'node:assert/strict';
import { test, type TestContext } from 'node:test';
import type { ReactNode } from 'react';
import { CompareView } from '../../src/views/git/compare-view';
import { FileAtRevision } from '../../src/views/git/file-at-revision';
import { RepoSummary } from '../../src/views/git/repo-summary';
import { RevisionDiff } from '../../src/views/git/revision-diff';
import { useVcs, type Versions } from '../../src/views/git/vcs';
import { createFakeLink, type FakeLink } from '../support/fake-link';
import { createHosts, renderInShell, type Rendered } from '../support/render-view';
import { repository } from './git-fixtures';

async function show(t: TestContext, node: ReactNode, link: FakeLink = createFakeLink()): Promise<Rendered> {
  const screen = await renderInShell(node, createHosts(link, 'test', {}), { width: 100, height: 20 });
  t.after(() => screen.destroy());
  return screen;
}

const named = (letter: string, label: string) => ({ hash: letter.repeat(40), label });

const fileOf = (path: string) => ({ path, oldPath: null, status: 'modified', insertions: 1, deletions: 0 });

test('a comparison marks a step that has not the file, and calls a commit with no name by its hash', async (t) => {
  const unnamed = named('c', 'three');
  Reflect.deleteProperty(unnamed, 'label');
  const link = createFakeLink({ 'get-git-graph-compare-detail': (_id: unknown, _folder: unknown, from: unknown) => (from === 'a'.repeat(40) ? { files: [fileOf('first.ts')] } : {}) });
  const screen = await show(t, <CompareView id="p" folder="/work/app" commits={[named('a', 'one'), named('b', 'two'), unnamed]} focused onClose={() => undefined} />, link);
  const frame = await screen.frame();
  assert.match(frame, /two→cccccccc/);
  assert.ok(frame.split('\n').some((line) => line.includes('first.ts') && line.includes('·')));
});

test('a file the computer sends no content for is empty', async (t) => {
  const link = createFakeLink({ 'get-git-graph-file-at-revision': {} });
  const screen = await show(t, <FileAtRevision id="p" folder="/work/app" revision={'abcdef12'.repeat(5)} path="notes.txt" focused />, link);
  const frame = await screen.frame();
  assert.match(frame, /notes\.txt at abcdef12/);
  assert.doesNotMatch(frame, /Loading|Error/);
});

const asked = { id: 'p', folder: '/work/app', from: 'a'.repeat(40), to: null, path: 'notes.txt' };

test('two versions the computer leaves out are no change', async (t) => {
  const link = createFakeLink({ 'get-git-graph-file-diff-between': {} });
  const screen = await show(t, <RevisionDiff asked={asked} view="unified" focused />, link);
  assert.match(await screen.frame(), /No changes/);
});

test('a diff the computer refuses says why', async (t) => {
  const link = createFakeLink({ 'get-git-graph-file-diff-between': { error: 'bad revision' } });
  const screen = await show(t, <RevisionDiff asked={asked} view="unified" focused />, link);
  assert.match(await screen.frame(), /Error: bad revision/);
});

test('a repository with no commits listed shows none', async (t) => {
  const bare = repository();
  delete bare.commits;
  const screen = await show(t, <RepoSummary repo={bare} />);
  const frame = await screen.frame();
  assert.match(frame, /\/work\/app/);
  assert.doesNotMatch(frame, /Latest commits/);
});

function VcsProbe({ seen }: Readonly<{ seen: { versions?: Versions } }>): ReactNode {
  seen.versions = useVcs('git-alone');
  return <text>{`reading ${seen.versions.vcs}`}</text>;
}

test('a project with only one of the two has nothing to toggle to', async (t) => {
  const seen: { versions?: Versions } = {};
  const screen = await show(t, <VcsProbe seen={seen} />, createFakeLink({ 'get-project-vcs': { ok: true, git: true, hg: false } }));
  await screen.run(() => seen.versions?.toggle());
  assert.match(await screen.frame(), /reading git/);
  assert.equal(seen.versions?.both, false);
});
