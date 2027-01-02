// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The data of the views of files: the tree and its commands, the lists, the environment files, the timeline, find
// and highlight.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { findCount, findInText, replaceMatches, stepMatch } from '../../../src/views/files/editor-find';
import { HIGHLIGHT_LIMIT, paintHighlights } from '../../../src/views/files/editor-highlight';
import { maskEnv } from '../../../src/views/files/env-mask';
import { filterLabel, listedRows, nextFilter, readListed, unopenable } from '../../../src/views/files/listed-data';
import { timelineDiff, timelineNote, timelineRows } from '../../../src/views/files/timeline-data';
import { createEntry, duplicateEntry, pasteClip, renameEntry, trashEntries } from '../../../src/views/files/tree-commands';
import { createPreferences } from '../../../src/ui/preferences';
import { listTree, treeRow } from '../../../src/views/files/tree-data';
import { createFakeLink } from '../../support/fake-link';
import { fakeDialogs, file, folder, TREE } from '../fixtures';

test('the root and the open folders are listed; a folder that is gone shows empty', async () => {
  const link = createFakeLink({
    'list-project-directory': (_root: string, rel: string) => (rel === 'gone' ? { ok: false, error: 'gone' } : { ok: true, entries: rel ? [file(`${rel}/a`)] : undefined }),
  });
  assert.deepEqual(await listTree(link, '/w', new Set(['src', 'gone'])), { '': [], gone: [], src: [file('src/a')] });
  link.answer('list-project-directory', { ok: false, error: 'No permission' });
  await assert.rejects(listTree(link, '/w', new Set()), /No permission/);
});

test('a row of the tree says what it is and whether it is ticked', () => {
  const state = { expanded: new Set(['src']), marked: new Set(['a.ts']) };
  assert.deepEqual(treeRow({ entry: folder('src'), depth: 0 }, state), { title: 'src/', detail: undefined, mark: ' ▾', tone: undefined, indent: 0 });
  assert.equal(treeRow({ entry: folder('lib'), depth: 1 }, state).mark, ' ▸');
  assert.deepEqual(treeRow({ entry: file('a.ts'), depth: 1 }, state), { title: 'a.ts', detail: '420 B', mark: '✓ ', tone: 'accent', indent: 2 });
});

const explorer = (dialogs: ReturnType<typeof fakeDialogs>) => {
  const link = createFakeLink({
    'create-project-entry': { ok: true },
    'manage-project-entry': { ok: true },
    'duplicate-project-entry': { ok: false, error: 'No room' },
    'paste-project-entry': { ok: true },
    'trash-project-entries': { ok: true, failed: [{ rel: 'b', error: 'busy' }] },
  });
  return { link, dialogs, root: '/w', preferences: createPreferences(null) };
};

test('a new file or folder is named first, in the folder of the cursor', async () => {
  const dialogs = fakeDialogs(' new.ts ', '  ', null, 'lib');
  const at = explorer(dialogs);
  assert.equal(await createEntry(at, file('src/a.ts'), 'file'), true);
  assert.equal(await createEntry(at, null, 'folder'), false);
  assert.equal(await createEntry(at, null, 'file'), false);
  assert.equal(await createEntry(at, folder('src'), 'folder'), true);
  assert.deepEqual(at.link.callsOf('create-project-entry'), [
    ['/w', 'src', 'new.ts', 'file'],
    ['/w', 'src', 'lib', 'folder'],
  ]);
  assert.deepEqual(dialogs.asked[0]?.asked, { title: 'New file', label: 'In src/. A name such as notes.md', verb: 'create' });
  assert.deepEqual(dialogs.asked[1]?.asked, { title: 'New folder', label: 'In the root folder. A name such as docs', verb: 'create' });
});

test('rename, duplicate and paste do what they say, and a failure is shown', async () => {
  const dialogs = fakeDialogs('b.ts', 'a.ts', ' ', null);
  const at = explorer(dialogs);
  const entry = file('a.ts');
  assert.equal(await renameEntry(at, entry), true);
  assert.equal(await renameEntry(at, entry), false);
  assert.equal(await renameEntry(at, entry), false);
  assert.equal(await renameEntry(at, entry), false);
  assert.deepEqual(at.link.callsOf('manage-project-entry'), [['/w', 'a.ts', 'rename', 'b.ts']]);
  assert.equal(await duplicateEntry(at, entry), true);
  assert.deepEqual(dialogs.notices, [{ text: 'No room', kind: 'error' }]);
  assert.equal(await pasteClip(at, { root: '/x', rels: ['d', 'd/e', 'f'], mode: 'move' }, folder('src')), true);
  assert.deepEqual(at.link.callsOf('paste-project-entry'), [
    ['/x', 'd', '/w', 'src', 'move'],
    ['/x', 'f', '/w', 'src', 'move'],
  ]);
  at.link.answer('paste-project-entry', null);
  assert.equal(await pasteClip(at, { root: '/x', rels: ['d'], mode: 'move' }, folder('src')), true);
  assert.deepEqual(dialogs.notices.at(-1), { text: 'Could not move it.', kind: 'error' });
});

test('the Trash asks first and says what it could not move', async () => {
  const dialogs = fakeDialogs(false, true, true);
  const at = explorer(dialogs);
  assert.equal(await trashEntries(at, []), false);
  assert.equal(await trashEntries(at, [file('a')]), false);
  assert.equal(at.link.callsOf('trash-project-entries').length, 0);
  assert.equal(await trashEntries(at, [folder('b'), file('b/c')]), true);
  assert.deepEqual(at.link.callsOf('trash-project-entries'), [['/w', ['b']]]);
  assert.match(dialogs.notices[0]?.text ?? '', /could not be moved:\nb: busy/);
  at.link.answer('trash-project-entries', null);
  assert.equal(await trashEntries(at, [file('a')]), true);
  assert.equal(dialogs.notices.length, 1);
});

const opened = {
  opened: [{ filePath: '/w/a.md', filename: 'a.md', displayPath: '/w', modified: null, exists: true, openedAt: 'x' }],
  pinned: [{ filePath: '/w/p.md', filename: 'p.md', displayPath: '/w', modified: null, exists: false }],
  pinnedProjects: [],
};
const memories = { global: { files: [{ filename: 'CLAUDE.md', filePath: '/h/CLAUDE.md', modified: 'x', displayPath: '~' }] }, projects: [] };

test('the lists stand in sections, each with its title', async () => {
  const link = createFakeLink({ 'get-opened-files': opened, 'get-memories': memories, 'get-project-tree': TREE });
  const data = await readListed(link);
  const rows = listedRows(data, 'all');
  assert.deepEqual(
    rows.map((row) => ('file' in row ? row.file.filePath : row.title)),
    ['Pinned', '/w/p.md', 'Opened', '/w/a.md', 'Global', '/h/CLAUDE.md'],
  );
  assert.ok(rows.some((row) => 'file' in row && row.pinned));
  assert.ok(rows.some((row) => 'file' in row && row.opened));
  assert.deepEqual(
    listedRows({ ...data, opened: { ...opened, pinnedProjects: ['__none__'] } }, 'agents')
      .map((row) => row.key.split(':')[0])
      .slice(-2),
    ['group', 'group'],
  );
});

test('the files with unsaved changes stand first, whatever is listed', async () => {
  const drafts = [{ filePath: '/w/a.md', exists: true }, { filePath: '/w/lost.md' }, { filePath: '/net/far.md', unreachable: true }];
  const link = createFakeLink({ 'get-opened-files': opened, 'get-memories': memories, 'get-project-tree': TREE }, { computer: { 'list-drafts': drafts } });
  const rows = listedRows(await readListed(link), 'agents').slice(0, 4);
  assert.deepEqual(
    rows.map((row) => ('file' in row ? [row.file.filePath, row.note, row.elsewhere ?? false] : row.title)),
    ['Unsaved changes', ['/w/a.md', '', false], ['/w/lost.md', 'File not found · changes kept', true], ['/net/far.md', 'Cannot be reached now · changes kept', true]],
  );
  // The draft of a file that is gone still opens; one out of reach waits.
  const why = rows.flatMap((row) => ('file' in row ? [unopenable(row.file) !== null] : []));
  assert.deepEqual(why, [false, false, true]);
  link.answer('list-drafts', () => Promise.reject(new Error('no store')));
  assert.deepEqual((await readListed(link)).drafts, []);
});

test('the filters follow one another', () => {
  assert.equal(nextFilter('all'), 'agents');
  assert.equal(nextFilter('opened'), 'all');
  assert.equal(filterLabel('agents'), 'Agent files');
  assert.equal(filterLabel('all'), 'All files');
});

test('a file that is gone or out of reach is not opened', () => {
  assert.equal(unopenable({ filePath: '/a' }), null);
  assert.match(unopenable({ filePath: '/a', exists: false }) ?? '', /no longer on the computer/);
  assert.match(unopenable({ filePath: '/a', unreachable: true }) ?? '', /cannot be reached/);
});

const PLACEHOLDER = '••••';

test('a local.sh shows its names and comments, and no value', () => {
  const shown = maskEnv(['#!/bin/bash', '# keys', 'A=1', 'export B="two', 'still the value"', 'C=', '#D=old', "E='a\\'", 'F=x\\"', 'G+=more', 'run --token abc', 'echo "open', 'closed"', ''].join('\n'));
  assert.equal(shown, ['#!/bin/bash', '# keys', `A=${PLACEHOLDER}`, `export B=${PLACEHOLDER}`, PLACEHOLDER, 'C=', `#D=${PLACEHOLDER}`, `E=${PLACEHOLDER}`, `F=${PLACEHOLDER}`, `G+=${PLACEHOLDER}`, PLACEHOLDER, PLACEHOLDER, PLACEHOLDER, ''].join('\n'));
  // nosemgrep: ajinabraham.njsscan.generic.hardcoded_secrets.node_secret -- a made-up line that must come out hidden
  assert.equal(maskEnv('A="x\\"\nsecret"\nB=2'), `A=${PLACEHOLDER}\n${PLACEHOLDER}\nB=${PLACEHOLDER}`);
});

const entry = { hash: 'h1', shortHash: 'h1', parents: [], authorName: 'Ada', authorEmail: 'a@b', date: 0, subject: 'feat', status: 'M', path: 'a.ts', oldPath: null };

test('the timeline lists what is not committed, then the commits', () => {
  const data = { ok: true, repoRoot: '/w', uncommitted: true, entries: [entry] };
  const rows = timelineRows(data, false, 3 * 3_600_000);
  assert.deepEqual(
    rows.map((row) => [row.subject, row.meta]),
    [
      ['Uncommitted changes', 'Working tree'],
      ['feat', 'Ada · 3h ago · h1'],
    ],
  );
  assert.equal(timelineRows(data, true).length, 1);
  assert.equal(timelineRows({ ...data, uncommitted: false }, false).length, 1);
  assert.equal(timelineNote(data), 'No commits yet.');
  assert.equal(timelineNote({ ...data, repoRoot: null }), 'Not in a Git repository, so there is no history to show.');
});

test('what a commit changed reads as a unified diff', async () => {
  const link = createFakeLink({ 'get-file-timeline-diff': { ok: true, oldContent: 'a\n', newContent: 'b\n', path: 'new.ts' } });
  const [working, commit] = timelineRows({ ok: true, repoRoot: '/w', uncommitted: true, entries: [entry] }, false);
  assert.ok(working && commit);
  assert.match(await timelineDiff(link, { root: '/w', path: 'a.ts' }, commit), /^--- a\/new\.ts\n\+\+\+ b\/new\.ts\n@@ /);
  link.answer('get-file-timeline-diff', { ok: true, oldContent: 'a\n', newContent: 'b\n' });
  assert.match(await timelineDiff(link, { root: '/w', path: 'a.ts' }, working), /^--- a\/a\.ts/);
  assert.deepEqual(link.callsOf('get-file-timeline-diff'), [
    ['/w', 'a.ts', 'h1', 'a.ts', null],
    ['/w', 'a.ts', null, null, null],
  ]);
  link.answer('get-file-timeline-diff', { ok: true });
  assert.equal(await timelineDiff(link, { root: '/w', path: 'a.ts' }, commit), '');
});

test('find in a text: matches, their count, the next one, and replacing', () => {
  const found = findInText('ab AB ab', { query: 'ab' });
  assert.equal(found.matches.length, 3);
  assert.deepEqual(findInText('x', { query: '' }), { matches: [], error: null });
  assert.match(findInText('x', { query: '(', isRegex: true }).error ?? '', /(Unterminated|missing)/i);
  assert.equal(stepMatch(found, { from: 0, to: 2 }, 1), 1);
  assert.equal(stepMatch(found, { from: 0, to: 0 }, -1), 2);
  assert.equal(findCount(found, 1), '2 of 3');
  assert.equal(findCount(found, -1), '? of 3');
  assert.equal(findCount({ matches: [], error: null }, 0), 'No results');
  assert.equal(findCount({ matches: [], error: 'bad' }, 0), 'bad');
  assert.equal(replaceMatches('ab AB ab', { query: 'ab', preserveCase: true }, { replace: 'xy', matches: found.matches }), 'xy XY xy');
});

/** A textarea that keeps what is painted on it: a tab and a Chinese character are two columns wide. */
function paintable(plainText: string) {
  const painted: [number, number, number, number][] = [];
  const measured: string[] = [];
  let cleared = 0;
  const wide = new Set(['\t', '中']);
  const measureText = (text: string): number => {
    measured.push(text);
    return Array.from(text, (one): number => (wide.has(one) ? 2 : 1)).reduce((sum, one) => sum + one, 0);
  };
  const target = {
    plainText,
    editBuffer: { measureText },
    addHighlight: (line: number, { start, end, styleId }: { start: number; end: number; styleId: number }) => painted.push([line, start, end, styleId]),
    clearAllHighlights: () => (cleared += 1),
  };
  return { target, painted, measured, cleared: () => cleared };
}

test('highlights are painted line by line, in columns of the screen', () => {
  // Two lines of four characters, each a column wide: nothing of them is measured.
  const { target, painted, measured, cleared } = paintable('abcd\nefgh');
  const captures = [
    [1, 3, 'keyword'],
    [2, 8, 'string'],
    [4, 5, 'comment'],
    [0, 1, 'unknown'],
    [0, 20, 'keyword'],
    [20, 21, 'keyword'],
  ] as const;
  paintHighlights(target, captures, (capture) => (capture === 'unknown' ? null : capture.length));
  assert.equal(cleared(), 1);
  assert.deepEqual(painted, [
    [0, 1, 3, 7],
    [0, 2, 1_000_000, 6],
    [1, 0, 3, 6],
    [0, 4, 1_000_000, 7],
    [0, 0, 1_000_000, 7],
    [1, 0, 4, 7],
  ]);
  assert.deepEqual(measured, []);
  assert.equal(HIGHLIGHT_LIMIT, 300_000);
});

test('a line with tabs or wide characters is measured from one piece to the next', () => {
  const { target, painted, measured } = paintable('x\n\ta中b');
  const captures = [
    [3, 4, 'a'],
    [4, 6, 'bb'],
    [2, 3, 'c'],
  ] as const;
  paintHighlights(target, captures, (capture) => capture.length);
  assert.deepEqual(painted, [
    [1, 2, 3, 1],
    [1, 3, 6, 2],
    [1, 0, 2, 1],
  ]);
  assert.deepEqual(measured, ['\t', 'a', '', '中b', '', '\t']);
});
