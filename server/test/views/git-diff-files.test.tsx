// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The diffs of a commit or a comparison: one file's between two revisions, every file's at once with find over them
// all, and who changed a file or open it at its changed line.
import { MOST_LINES } from '../../src/ui/diff-split';
import assert from 'node:assert/strict';
import { test, type TestContext } from 'node:test';
import type { FileChange } from '@axiboard/shared/remote/dto-git';
import { AllDiffs } from '../../src/views/git/all-diffs';
import { FilesPane } from '../../src/views/git/files-pane';
import { RevisionDiff, revisionDiff, type Revisions } from '../../src/views/git/revision-diff';
import { createFakeLink, type Answers, type FakeLink, type FakeLinkOptions } from '../support/fake-link';
import { assertInOrder } from '../support/in-order';
import { createHosts, renderInShell, type Rendered } from '../support/render-view';
import { notice } from './screen';

const FROM = 'a'.repeat(40);
const TO = 'b'.repeat(40);
const asked = (extra: Partial<Revisions> = {}): Revisions => ({ id: 'p', folder: '/work/app', from: FROM, to: TO, path: 'notes.unknown', ...extra });
const versions = (oldContent: string, newContent: string): Answers => ({ 'get-git-graph-file-diff-between': { ok: true, oldContent, newContent } });
const read = (answers: Answers, extra: Partial<Revisions> = {}): Promise<string> => revisionDiff(createFakeLink(answers), asked(extra));

const HEADER = 'diff --git a/notes.unknown b/notes.unknown';

test('the diff of a file has the header git writes, and says a new, deleted or binary file', async () => {
  assertInOrder(await read(versions('a\n', 'b\n')), HEADER, '--- a/notes.unknown', '+++ b/notes.unknown', '@@ -1,1 +1,1 @@');
  assert.match(await read(versions('', 'b\n'), { status: 'added' }), /new file mode[\s\S]*\+b/);
  assert.equal(await read(versions('', ''), { status: 'deleted' }), `${HEADER}\ndeleted file mode 100644\n`);
  assert.equal(await read({ 'get-git-graph-file-diff-between': { error: 'File type cannot be previewed' } }), `${HEADER}\nBinary files a/notes.unknown and b/notes.unknown differ\n`);
  assert.match(await read(versions('P\0NG', 'x')), /Binary files/);
  assert.match(await read(versions('x', 'P\0NG'), { oldPath: 'notes.unknown' }), /Binary files/);
  await assert.rejects(read({ 'get-git-graph-file-diff-between': { error: 'bad revision' } }), /bad revision/);
});

test('the same text at both is only a mode or a submodule, and nothing sent is no change', async () => {
  assert.match(await read(versions('a\n', 'a\n')), /Same text: only the file's mode, or a submodule's commit, changed\./);
  assert.equal(await read({ 'get-git-graph-file-diff-between': {} }), '');
});

test('a renamed file is compared with what it was under its old name', async () => {
  const answers: Answers = { ...versions('', 'new\n'), 'get-git-graph-file-at-revision': { ok: true, content: 'old\n' } };
  const diff = await read(answers, { oldPath: 'was.unknown' });
  assertInOrder(diff, 'diff --git a/was.unknown b/notes.unknown', 'rename from was.unknown', 'rename to notes.unknown', '-old', '+new');
  const same = await read({ ...versions('', 'old\n'), 'get-git-graph-file-at-revision': { ok: true, content: 'old\n' } }, { oldPath: 'was.unknown' });
  assert.equal(same, 'diff --git a/was.unknown b/notes.unknown\nrename from was.unknown\nrename to notes.unknown\n');
  const unread = await read({ ...versions('before\n', 'new\n'), 'get-git-graph-file-at-revision': { ok: false } }, { oldPath: 'was.unknown' });
  assert.match(unread, /-before/);
});

async function show(t: TestContext, node: Parameters<typeof renderInShell>[0], answers: Answers, options: FakeLinkOptions = {}): Promise<Rendered & { link: FakeLink }> {
  const link = createFakeLink(answers, options);
  const screen = await renderInShell(node, createHosts(link, 'test', {}), { width: 120, height: 24 });
  t.after(() => screen.destroy());
  await screen.settle();
  return { ...screen, link };
}

test('a diff between revisions asks who changed its file, and opens it at the changed line', async (t) => {
  const screen = await show(t, <RevisionDiff asked={asked({ id: 'hg:p' })} focused />, versions('a\nb\n', 'a\nB\n'));
  await screen.press('b');
  assert.deepEqual(screen.place(), { viewId: 'agents.who', target: { focusOn: { filePath: '/work/app/notes.unknown' } } });
  await screen.press('e');
  assert.deepEqual(screen.place(), { viewId: 'files.editor', target: { projectId: 'p', folder: '/work/app', focusOn: { filePath: '/work/app/notes.unknown', panel: '1', line: '2' } } });
});

test('a computer that cannot tell who changed a file, or read one, offers neither', async (t) => {
  const screen = await show(t, <RevisionDiff asked={asked()} focused />, versions('a\n', 'b\n'), { missing: ['get-file-sessions', 'read-project-file'] });
  assert.ok(!screen.hints().some((hint) => hint.label === 'who changed it' || hint.label === 'open file'));
});

test('a diff with no change has no file to ask about or open', async (t) => {
  const screen = await show(t, <RevisionDiff asked={asked()} focused />, { 'get-git-graph-file-diff-between': {} });
  const before = screen.place();
  await screen.press('b', 'e');
  assert.deepEqual(screen.place(), before);
});

const fileOf = (path: string, extra: Partial<FileChange> = {}): FileChange => ({ path, oldPath: null, status: 'modified', insertions: 1, deletions: 1, ...extra });
const RANGE = { id: 'p', folder: '/work/app', from: FROM, to: TO };

test('every file of a commit at once, where find goes over them all with their count', async (t) => {
  const answers: Answers = { 'get-git-graph-file-diff-between': (...params: readonly unknown[]) => (params[4] === 'bad.unknown' ? { error: 'gone' } : { ok: true, oldContent: 'x\n', newContent: `needle ${String(params[4])}\n` }) };
  const screen = await show(t, <AllDiffs range={RANGE} files={[fileOf('one.unknown'), fileOf('bad.unknown'), fileOf('two.unknown')]} focused />, answers);
  const frame = await screen.frame();
  assertInOrder(frame, 'one.unknown', 'needle one.unknown', 'bad.unknown', 'gone', 'two.unknown', 'needle two.unknown');
  assert.doesNotMatch(frame, /Reading/);
  await screen.press('/');
  await screen.type('needle');
  assert.match(await screen.frame(), /1 of 2/);
  await screen.press('return');
  assert.match(await screen.frame(), /2 of 2/);
});

test('what is still read is said, and reading stops where the diff would be cut', async (t) => {
  const waiting = await show(t, <AllDiffs range={RANGE} files={[fileOf('one.unknown'), fileOf('two.unknown')]} focused />, {
    'get-git-graph-file-diff-between': (...params: readonly unknown[]) => (params[4] === 'one.unknown' ? { ok: true, oldContent: '', newContent: 'a\n' } : new Promise(() => {})),
  });
  assert.match(await waiting.frame(), /Reading the diffs: 1 of 2 files…[\s\S]*one\.unknown/);
  const long = Array.from({ length: MOST_LINES + 1 }, (_, at) => `l${at}`).join('\n');
  const large = await show(t, <AllDiffs range={RANGE} files={[fileOf('big.unknown'), fileOf('two.unknown')]} focused />, versions('', long));
  assert.match(await large.frame(), /Only the first 1 of 2 files are read/);
  assert.equal(large.link.callsOf('get-git-graph-file-diff-between').length, 1);
});

test('of many files the first shows at once, then the others together', async (t) => {
  const files = Array.from({ length: 30 }, (_, at) => fileOf(`f${at}.unknown`));
  const screen = await show(t, <AllDiffs range={RANGE} files={files} focused />, {
    'get-git-graph-file-diff-between': (...params: readonly unknown[]) => (params[4] === 'f25.unknown' ? new Promise(() => {}) : { ok: true, oldContent: '', newContent: 'a\n' }),
  });
  assert.equal(screen.link.callsOf('get-git-graph-file-diff-between').length, 26);
  assert.match(await screen.frame(), /Reading the diffs: 21 of 30 files…/);
});

test('a pane that goes away stops reading', async () => {
  let answer: (value: unknown) => void = () => {};
  const first = new Promise((resolve) => {
    answer = resolve;
  });
  const link = createFakeLink({ 'get-git-graph-file-diff-between': () => first });
  const screen = await renderInShell(<AllDiffs range={RANGE} files={[fileOf('one.unknown'), fileOf('two.unknown')]} focused />, createHosts(link, 'test', {}), { width: 100, height: 20 });
  await screen.destroy();
  answer({ ok: true, oldContent: '', newContent: 'a\n' });
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(link.callsOf('get-git-graph-file-diff-between').length, 1);
});

const PANE_ANSWERS: Answers = {
  ...versions('old\n', 'new\n'),
  'get-git-graph-repo-config': { config: {} },
  'get-git-graph-global-preferences': { preferences: { fileViewType: 'list' } },
};

const pane = <FilesPane {...RANGE} files={[fileOf('one.unknown'), fileOf('two.unknown')]} focused record={{ review: TO, reset: null }} onClose={() => undefined} />;

test('the files of a commit: a shows every diff, b asks who changed the file, from the list or its menu', async (t) => {
  const screen = await show(t, pane, PANE_ANSWERS);
  await screen.press('a');
  assertInOrder(await screen.frame(), 'one.unknown', 'two.unknown');
  assert.equal(screen.link.callsOf('get-git-graph-file-diff-between').filter((call) => call.at(-1) === 'two.unknown').length, 1);
  await screen.press('a', 'left', 'b');
  assert.deepEqual(screen.place().target, { focusOn: { filePath: '/work/app/one.unknown' } });
  await screen.press('down', '.');
  await screen.run(() => {
    const [menu] = screen.hosts.dialogs.asked.get();
    assert.ok(menu?.kind === 'pick');
    const who = menu.choices.find((choice) => choice.title === 'Who changed it');
    menu.answer(who?.id ?? null);
  });
  assert.deepEqual(screen.place().target, { focusOn: { filePath: '/work/app/two.unknown' } });
});

test('on a folder row, and where the computer cannot tell, no one is asked who changed a file', async (t) => {
  const folders = { ...PANE_ANSWERS, 'get-git-graph-global-preferences': { preferences: {} } };
  const tree = <FilesPane {...RANGE} files={[fileOf('src/one.unknown')]} focused record={{ review: TO, reset: null }} onClose={() => undefined} />;
  const screen = await show(t, tree, folders);
  await screen.press('home');
  assert.ok(!screen.hints().some((hint) => hint.label === 'who changed it'));
  const cannot = await show(t, pane, PANE_ANSWERS, { missing: ['get-file-sessions'] });
  assert.ok(!cannot.hints().some((hint) => hint.label === 'who changed it'));
  await cannot.press('.');
  const [menu] = cannot.hosts.dialogs.asked.get();
  assert.ok(menu?.kind === 'pick');
  assert.ok(!menu.choices.some((choice) => choice.title === 'Who changed it'));
});

test('a file the commit deleted is not opened: e says there is nothing to open', async (t) => {
  const screen = await show(t, <RevisionDiff asked={asked({ status: 'deleted' })} focused />, versions('a\n', ''));
  const before = screen.place();
  await screen.press('e');
  assert.equal(notice(screen), 'notes.unknown is deleted here: there is nothing to open.');
  assert.deepEqual(screen.place(), before);
});
