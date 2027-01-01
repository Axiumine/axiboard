// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The editor's tabs and unsaved text when a tree renames, moves or trashes their files.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createPreferences, type Preferences } from '../../../src/ui/preferences';
import { EDITOR_TABS, tabOf } from '../../../src/views/files/editor-tabs';
import { followMove, followTrash } from '../../../src/views/files/tree-follow';
import { createFakeLink } from '../../support/fake-link';

const inFolder = (path: string) => tabOf({ root: '/w', path });

function opened(): Preferences {
  const preferences = createPreferences(null);
  preferences.set(EDITOR_TABS, { 'project:p1': [inFolder('src/a.ts'), inFolder('keep.ts')], listed: [tabOf({ filePath: '/w/src/b.md' })] });
  return preferences;
}

const said = (preferences: Preferences) => Object.values(preferences.get(EDITOR_TABS)).map((tabs) => tabs.map(({ path, root, rel }) => [path, root, rel]));

test('tabs follow a file or a folder renamed or moved, into another folder of the tree too', () => {
  const preferences = opened();
  followMove(preferences, { from: '/w/src', to: '/w/lib', root: '/w' });
  assert.deepEqual(said(preferences), [
    [
      ['/w/lib/a.ts', '/w', 'lib/a.ts'],
      ['/w/keep.ts', '/w', 'keep.ts'],
    ],
    [['/w/lib/b.md', undefined, undefined]],
  ]);
  followMove(preferences, { from: '/w/lib', to: '/x/lib', root: '/x' });
  assert.deepEqual(said(preferences)[0]?.[0], ['/x/lib/a.ts', '/x', 'lib/a.ts']);
});

test('a file moved onto a tab left of one that was there keeps one tab', () => {
  const preferences = opened();
  followMove(preferences, { from: '/w/src/a.ts', to: '/w/keep.ts', root: '/w' });
  assert.deepEqual(said(preferences)[0], [['/w/keep.ts', '/w', 'keep.ts']]);
});

test('what went to the Trash has no tab and no unsaved text left', async () => {
  const preferences = opened();
  const drafts = [
    { filePath: '/w/src/a.ts', exists: false },
    { filePath: '/w/keep.ts', exists: true },
  ];
  const link = createFakeLink({}, { computer: { 'list-drafts': drafts } });
  await followTrash(link, preferences, ['/w/src']);
  assert.deepEqual(said(preferences), [[['/w/keep.ts', '/w', 'keep.ts']], []]);
  assert.deepEqual(link.callsOf('draft-remove'), [['/w/src/a.ts', {}]]);
});
