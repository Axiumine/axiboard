// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Every difference on one page (all-diffs.tsx): folding, the next file, the viewed marks and the one text.
import assert from 'node:assert/strict';
import { test, type TestContext } from 'node:test';
import { AllDiffs, wholeDiff, type DiffFile, type Viewed } from '../../../src/views/forges/all-diffs';
import { createStore } from '../../../src/ui/store';
import { createFakeLink } from '../../support/fake-link';
import { createHosts, renderInShell, type Rendered } from '../../support/render-view';

const file = (over: Partial<DiffFile> & Pick<DiffFile, 'path'>): DiffFile => ({ oldPath: over.path, patch: '@@ -1 +1 @@\n-before\n+after\n', insertions: 1, deletions: 1, note: 'No text changed.', read: null, ...over });

const long = `@@ -1,6000 +1,6000 @@\n${' line\n'.repeat(6000)}`;

const FILES: DiffFile[] = [
  file({ path: 'one.ts' }),
  file({ path: 'two.ts', oldPath: 'old.ts', patch: '@@ -1 +1 @@\n-x\n+second' }),
  file({ path: 'bin.png', patch: '', note: 'A binary file.' }),
  file({ path: 'read.ts', patch: '', read: () => Promise.resolve({ patch: '@@ -1 +1 @@\n-q\n+fetched\n', note: 'none' }) }),
  file({ path: 'same.ts', patch: '', read: () => Promise.resolve({ patch: '', note: 'Its text did not change.' }) }),
  file({ path: 'plain', patch: 'Binary files differ', note: 'Binary.' }),
  file({ path: 'noext' }),
];

async function show(t: TestContext, node: Parameters<typeof renderInShell>[0]): Promise<Rendered> {
  const screen = await renderInShell(node, createHosts(createFakeLink(), 'test', {}), { width: 120, height: 60 });
  t.after(screen.destroy);
  return screen;
}

test('each file with a patch is open, return folds one, e and c all of them, and f goes on', async (t) => {
  const texts: number[] = [];
  const screen = await show(t, <AllDiffs files={FILES} focused onText={() => texts.push(1)} />);
  const frame = await screen.frame();
  for (const part of [/▾ one\.ts {2}\+1 -1/, /after/, /old\.ts → two\.ts/, /second/, /▸ bin\.png/, /Binary\./]) assert.match(frame, part);
  await screen.press('return');
  assert.match(await screen.frame(), /▸ one\.ts/);
  await screen.press('return');
  assert.match(await screen.frame(), /▾ one\.ts/);
  await screen.press('f', 'f', 'return');
  assert.match(await screen.frame(), /A binary file\./);
  await screen.press('f', 'return');
  assert.match(await screen.frame(), /fetched/);
  await screen.press('f', 'return');
  assert.match(await screen.frame(), /Its text did not change\./);
  await screen.press('shift+f', 'shift+f', 'c');
  assert.doesNotMatch(await screen.frame(), /▾/);
  await screen.press('e');
  assert.match(await screen.frame(), /▾ one\.ts/);
  await screen.press('v', 'v', 'a');
  assert.deepEqual(texts, [1]);
  assert.ok(!screen.hints().some((hint) => hint.label === 'viewed'));
  await screen.click('bin.png');
});

test('space turns the viewed mark of the file under the cursor', async (t) => {
  const store = createStore<Viewed>({ 'two.ts': 'DISMISSED' });
  const marks: unknown[] = [];
  const screen = await show(t, <AllDiffs files={FILES.slice(0, 2)} focused onText={() => undefined} marks={{ store, set: (path, on) => marks.push([path, on]) }} />);
  assert.match(await screen.frame(), /viewed, changed since/);
  await screen.press('space');
  await screen.run(() => store.set(() => ({ 'one.ts': 'VIEWED' })));
  await screen.press('space');
  assert.deepEqual(marks, [
    ['one.ts', true],
    ['one.ts', false],
  ]);
});

test('long diffs start folded, and no file is said', async (t) => {
  const screen = await show(t, <AllDiffs files={[file({ path: 'big.ts', patch: long })]} focused onText={() => undefined} />);
  assert.match(await screen.frame(), /Long diffs start folded \(1\): return opens one\./);
  const none = await show(t, <AllDiffs files={[]} focused onText={() => undefined} />);
  assert.match(await none.frame(), /No files changed\./);
});

test('a file whose text cannot be read says why, above the next one', async (t) => {
  const files = [file({ path: 'gone.ts', patch: '', read: () => Promise.reject(new Error('Not there.')) }), file({ path: 'next.ts' })];
  const screen = await show(t, <AllDiffs files={files} focused onText={() => undefined} />);
  await screen.press('return');
  const frame = await screen.frame();
  assert.match(frame, /Error: Not there\./);
  assert.match(frame, /▾ next\.ts/);
});

test('the one text names each file, and ends each patch with a line', () => {
  const text = wholeDiff(FILES.slice(0, 3));
  assert.match(text, /diff --git a\/old\.ts b\/two\.ts\n--- a\/old\.ts\n\+\+\+ b\/two\.ts\n@@ -1 \+1 @@\n-x\n\+second\n/);
  assert.match(text, /diff --git a\/bin\.png b\/bin\.png\n--- a\/bin\.png\n\+\+\+ b\/bin\.png\n$/);
});
