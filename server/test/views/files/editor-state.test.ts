// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The editor's tabs as they are kept, the drafts of unsaved text, and untitled files, against a made-up engine.
import assert from 'node:assert/strict';
import { homedir } from 'node:os';
import { test, type TestContext } from 'node:test';
import { createKeeper, listDrafts, readDraft, type Draft, type Heard, type Held } from '../../../src/views/files/editor-drafts';
import { openDocument } from '../../../src/views/files/document';
import { loadFile } from '../../../src/views/files/editor-open';
import { changeTabs, EDITOR_TABS, lastUsed, pinTab, placedTab, refOf, rekeyEditorTabs, scopeOfTarget, showTab, tabOf, withoutTabs, type Tab } from '../../../src/views/files/editor-tabs';
import { saveAs, untitledIn } from '../../../src/views/files/editor-untitled';
import { openUntitled } from '../../../src/views/files/editor-new';
import { createPreferences } from '../../../src/ui/preferences';
import { createFakeLink } from '../../support/fake-link';
import { fakeDialogs, V1, V2 } from '../fixtures';

const tab = (path: string, used = 0, pinned = false): Tab => ({ path, used, pinned });
const paths = (tabs: readonly Tab[]): string[] => tabs.map((one) => one.path);

test('a file shown comes after the one shown, never among the pinned, and one there keeps its place', () => {
  const first = showTab([], tab('a'));
  assert.deepEqual(first, [tab('a', 1)]);
  assert.equal(showTab(first, tab('a')), first);
  const two = showTab(first, tab('b'));
  assert.deepEqual(paths(two), ['a', 'b']);
  const back = showTab(two, tab('a'));
  assert.equal(lastUsed(back)?.path, 'a');
  assert.deepEqual(paths(showTab([tab('p', 5, true), tab('q', 1, true), tab('r')], tab('s'))), ['p', 'q', 's', 'r']);
});

test('only so many tabs are kept, and no pinned one goes', () => {
  let tabs = showTab([], tab('pinned'));
  tabs = pinTab(tabs, 'pinned', true);
  for (let n = 0; n < 40; n += 1) tabs = showTab(tabs, tab(`f${n}`));
  assert.equal(tabs.length, 40);
  assert.ok(paths(tabs).includes('pinned'));
  assert.ok(!paths(tabs).includes('f0'));
});

test('a tab is pinned to the start, placed, and taken away', () => {
  const tabs = [tab('a', 1), tab('b', 2)];
  assert.deepEqual(paths(pinTab(tabs, 'b', true)), ['b', 'a']);
  assert.equal(pinTab(tabs, 'b', false), tabs);
  assert.equal(pinTab(tabs, 'z', true), tabs);
  const placed = placedTab(tabs, 'a', { line: 3, column: 2 });
  assert.equal(placed[0]?.line, 3);
  assert.equal(placedTab(placed, 'a', { line: 3, column: 2 }), placed);
  assert.equal(placedTab(placed, 'z', { line: 1, column: 1 }), placed);
  assert.deepEqual(paths(withoutTabs(tabs, new Set(['a']))), ['b']);
});

test('each place has its tabs, kept in the preferences and read back whole', () => {
  assert.deepEqual([scopeOfTarget({ sessionId: 's', projectId: 'p' }), scopeOfTarget({ projectId: 'p' }), scopeOfTarget({})], ['session:s', 'project:p', 'listed']);
  assert.equal(EDITOR_TABS.read('junk'), undefined);
  const read = EDITOR_TABS.read({ a: 'junk', b: [null, { path: '' }, { path: '/x', used: 2, line: -1 }, { path: '/y', root: '/', rel: 'y', anyPath: true, untitled: true, pinned: true, column: 3 }] });
  assert.deepEqual(paths(read?.['b'] ?? []), ['/y', '/x']);
  assert.deepEqual(read?.['a'], []);
  const preferences = createPreferences(null);
  changeTabs(preferences, 'session:1', (tabs) => showTab(tabs, tab('a')));
  changeTabs(preferences, 'session:1', (tabs) => tabs);
  rekeyEditorTabs(preferences, '1', '2');
  rekeyEditorTabs(preferences, '3', '4');
  assert.deepEqual(Object.keys(preferences.get(EDITOR_TABS)), ['session:2']);
});

test('a tab says which file it is, as it was opened', () => {
  assert.deepEqual(refOf(tabOf({ root: '/w', path: 'a' })), { root: '/w', path: 'a' });
  assert.deepEqual(refOf(tabOf({ filePath: '/w/a', anyPath: true })), { filePath: '/w/a', anyPath: true });
  assert.deepEqual(refOf(tabOf({ filePath: '/w/a' })), { filePath: '/w/a' });
  assert.equal(tabOf({ filePath: '/w/a' }, { untitled: true }).untitled, true);
});

test('drafts are read as the engine keeps them, whatever it answers', async () => {
  const link = createFakeLink({}, { computer: { 'draft-get': { filePath: '/w/a', content: 'x', base: '', updatedAt: 'now' }, 'list-drafts': [{ filePath: '/w/a', exists: true }, { filePath: '/w/b', unreachable: true }, { nothing: 1 }, 3] } });
  assert.deepEqual(await readDraft(link, '/w/a'), { content: 'x', base: '' });
  assert.deepEqual(await listDrafts(link), [
    { filePath: '/w/a', exists: true, unreachable: false },
    { filePath: '/w/b', exists: false, unreachable: true },
  ]);
  link.answer('draft-get', { content: 1 });
  link.answer('list-drafts', null);
  assert.deepEqual([await readDraft(link, '/w/a'), await listDrafts(link)], [null, []]);
  link.answer('draft-get', 3);
  assert.equal(await readDraft(link, '/w/a'), null);
});

/** A keeper of '/w/a' with the text the test sets, and time that the test moves. */
function keeping(t: TestContext, stored: Draft | null = null) {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'] });
  const link = createFakeLink();
  const held = { content: 'one', base: 'one', dirty: false };
  const failures: (string | null)[] = [];
  let broken = false;
  const read = (): Held => {
    if (broken) throw new Error('no text');
    return { ...held };
  };
  const clashes: (Heard | null)[] = [];
  const keeper = createKeeper({ link, path: '/w/a', read, failed: (why) => failures.push(why), stored, clashed: (theirs) => clashes.push(theirs) });
  const write = (content: string): void => {
    Object.assign(held, { content, dirty: content !== held.base });
    keeper.note();
  };
  const settle = (): Promise<void> => new Promise((resolve) => setImmediate(resolve));
  const tick = async (ms = 400): Promise<void> => {
    t.mock.timers.tick(ms);
    await settle();
  };
  const break_ = (): void => {
    broken = true;
  };
  /** What the editor does with a change the keeper answers: it puts it in its text. */
  const hear = (change: object): Heard | null => {
    const heard = keeper.heard({ filePath: '/w/a', ...change });
    if (heard) Object.assign(held, { content: heard.content, dirty: heard.dirty });
    return heard;
  };
  return { link, held, keeper, write, tick, failures, break_, settle, hear, clashes };
}

test('what is typed is written a moment after, and at the latest after two seconds of typing', async (t) => {
  const { link, write, tick } = keeping(t);
  write('onex');
  await tick(200);
  write('onexy');
  await tick(200);
  assert.equal(link.callsOf('draft-set').length, 0);
  await tick(200);
  assert.deepEqual(link.callsOf('draft-set'), [['/w/a', { content: 'onexy', base: 'one', over: 'one' }]]);
  for (let n = 0; n < 12; n += 1) {
    write(`typing${n}`);
    await tick(200);
  }
  assert.equal(link.callsOf('draft-set').length, 2);
});

test('a text that is the file’s again drops its draft, and the same text is not written twice', async (t) => {
  const { link, held, keeper, write, tick, failures } = keeping(t, { content: 'onex', base: 'one' });
  Object.assign(held, { content: 'onex', dirty: true });
  keeper.flush();
  assert.equal(link.callsOf('draft-set').length, 0);
  held.base = 'two';
  keeper.flush();
  assert.equal(link.callsOf('draft-set').length, 1);
  write('two');
  await tick();
  assert.deepEqual(link.callsOf('draft-remove'), [['/w/a', { content: 'two', over: 'onex' }]]);
  keeper.flush();
  assert.equal(link.callsOf('draft-remove').length, 1);
  assert.ok(failures.every((why) => why === null));
});

test('edits that are let go stay gone until something more is typed', async (t) => {
  const { link, held, keeper, write, tick } = keeping(t);
  write('x');
  await tick();
  keeper.discard();
  keeper.flush();
  assert.deepEqual([link.callsOf('draft-set').length, link.callsOf('draft-remove').length], [1, 1]);
  held.content = 'x';
  write('xy');
  await tick();
  assert.equal(link.callsOf('draft-set').length, 2);
});

test('a draft that cannot be written is said, and tried again', async (t) => {
  const { link, keeper, write, tick, failures, break_, settle } = keeping(t);
  link.answer('draft-set', { ok: false, error: 'disk full' });
  write('x');
  await tick();
  link.answer('draft-set', null);
  keeper.flush();
  await settle();
  link.answer('draft-set', () => Promise.reject(new Error('gone')));
  link.answer('draft-remove', () => Promise.reject(new Error('gone')));
  keeper.flush();
  await settle();
  assert.deepEqual(failures, ['disk full', 'unknown error', 'gone']);
  keeper.discard();
  break_();
  write('y');
  await tick();
  assert.equal(failures.at(-1), 'no text');
});

test('what another window did to the draft is taken, and its own writes are not', async (t) => {
  const { link, keeper, write, tick, hear, clashes } = keeping(t);
  write('x');
  await tick();
  assert.equal(keeper.heard({ filePath: '/w/a', state: 'dirty', content: 'x', base: 'one' }), null);
  assert.equal(keeper.heard({ filePath: '/w/b', state: 'dirty', content: 'y' }), null);
  assert.equal(keeper.heard({ filePath: '/w/a', state: 'dirty' }), null);
  assert.equal(keeper.heard(null), null);
  assert.deepEqual(hear({ state: 'dirty', content: 'theirs', over: 'x' }), { content: 'theirs', dirty: true });
  assert.deepEqual(hear({ state: 'dirty', content: 'more', base: 'one' }), { content: 'more', dirty: true });
  assert.deepEqual(hear({ state: 'clean', content: 'saved' }), { content: 'saved', dirty: false });
  assert.equal(link.callsOf('draft-set').length, 1);
  assert.deepEqual(clashes.filter(Boolean), []);
});

test('another window’s text is held while something typed here waits, and nothing is written over it', async (t) => {
  const { link, keeper, write, tick, hear, clashes } = keeping(t);
  write('mine');
  // Typed and not written yet.
  assert.equal(hear({ state: 'dirty', content: 'theirs', over: 'one' }), null);
  assert.deepEqual(clashes, [{ content: 'theirs', dirty: true }]);
  write('mine more');
  await tick();
  keeper.flush();
  assert.equal(link.callsOf('draft-set').length, 0);
  assert.equal(hear({ state: 'dirty', content: 'theirs more' }), null);
  assert.equal(keeper.answer('mine'), null);
  assert.deepEqual(link.callsOf('draft-set'), [['/w/a', { content: 'mine more', base: 'one', over: 'theirs more' }]]);
  assert.equal(clashes.at(-1), null);
  assert.equal(keeper.answer('mine'), null);
});

test('the other window’s text can be taken, and one that says the same ends the question', async (t) => {
  const { link, held, keeper, write, tick, hear, clashes } = keeping(t);
  write('mine');
  hear({ state: 'dirty', content: 'theirs' });
  assert.deepEqual(keeper.answer('theirs'), { content: 'theirs', dirty: true });
  Object.assign(held, { content: 'theirs' });
  keeper.flush();
  await tick();
  assert.deepEqual(link.callsOf('draft-set'), [['/w/a', { content: 'theirs', base: 'one', over: 'theirs' }]]);
  write('again');
  hear({ state: 'dirty', content: 'else' });
  assert.deepEqual(hear({ state: 'dirty', content: 'again' }), { content: 'again', dirty: true });
  assert.equal(clashes.at(-1), null);
});

test('a change made with no sight of what was written here is held too, and so is one that crosses a write', async (t) => {
  const { link, keeper, write, tick, settle, hear, clashes } = keeping(t);
  write('mine');
  await tick();
  // Written on the file's text: the other window had not seen 'mine'.
  assert.equal(hear({ state: 'dirty', content: 'theirs', over: 'one' }), null);
  assert.deepEqual(clashes.at(-1), { content: 'theirs', dirty: true });
  keeper.answer('mine');
  await settle();
  // A write the engine has not answered yet.
  const answered = Promise.withResolvers<unknown>();
  link.answer('draft-set', () => answered.promise);
  write('mine again');
  keeper.flush();
  assert.equal(hear({ state: 'dirty', content: 'crossing', over: 'mine again' }), null);
  assert.deepEqual(clashes.at(-1), { content: 'crossing', dirty: true });
});

test('a save over there leaves the text typed here, and its copy is written again', async (t) => {
  const { link, keeper, write, tick, hear, clashes } = keeping(t);
  write('mine');
  assert.equal(hear({ state: 'clean', content: 'theirs saved' }), null);
  assert.deepEqual(link.callsOf('draft-set'), [['/w/a', { content: 'mine', base: 'one', over: 'one' }]]);
  await tick();
  // The same while a question waits: the question goes.
  write('mine more');
  hear({ state: 'dirty', content: 'theirs' });
  assert.equal(hear({ state: 'clean', content: 'theirs saved' }), null);
  assert.equal(clashes.at(-1), null);
  assert.equal(link.callsOf('draft-set').length, 2);
  assert.equal(keeper.answer('theirs'), null);
});

test('edits let go while a question waits leave the other window’s copy', (t) => {
  const { link, keeper, write, hear, clashes } = keeping(t);
  write('mine');
  hear({ state: 'dirty', content: 'theirs' });
  keeper.discard();
  assert.equal(clashes.at(-1), null);
  assert.equal(link.callsOf('draft-remove').length, 0);
});

test('a copy that could not be written is held against what another window writes', async (t) => {
  const { link, write, tick, hear, clashes } = keeping(t);
  link.answer('draft-set', { ok: false, error: 'disk full' });
  write('mine');
  await tick();
  assert.equal(hear({ state: 'dirty', content: 'theirs', over: 'one' }), null);
  assert.deepEqual(clashes.at(-1), { content: 'theirs', dirty: true });
});

const gone = { ok: false, code: 'ENOENT' };
const ref = { root: '/w', path: 'a' };

test('a file opens with its draft, and a draft outlives its file', async () => {
  const link = createFakeLink({ 'read-project-file': { ok: true, content: 'disk', version: V1 } });
  assert.deepEqual(await loadFile(link, ref), { document: await openDocument(link, ref), draft: null });
  link.answer('draft-get', () => Promise.reject(new Error('no store')));
  assert.equal((await loadFile(link, ref)).draft, null);
  link.answer('draft-get', { content: 'mine', base: 'disk' });
  assert.equal((await loadFile(link, ref)).draft?.content, 'mine');
  link.answer('read-project-file', gone);
  assert.deepEqual((await loadFile(link, ref)).document, { kind: 'text', content: 'disk', version: 'da39a3ee5e6b4b0d3255bfef95601890afd80709', missing: true });
  link.answer('read-project-file', { ok: true, previewType: 'image' });
  link.answer('list-project-directory', { ok: true });
  assert.deepEqual((await loadFile(link, ref)).document, { kind: 'text', content: 'disk', version: '0'.repeat(40) });
});

test('an untitled file takes the first name nothing has', async () => {
  const link = createFakeLink({}, { computer: { 'read-file-for-panel': (path: string) => (path.endsWith('Untitled-4.md') ? gone : { ok: true }), 'list-drafts': [{ filePath: '/w/Untitled-2.md', exists: false }] } });
  assert.equal(await untitledIn(link, '/w', new Set(['/w/Untitled-1.md'])), '/w/Untitled-4.md');
  link.answer('read-file-for-panel', null);
  await assert.rejects(untitledIn(link, '/w', new Set()), /No name is free/);
});

test('saving an untitled file asks where, and asks before it replaces a file', async () => {
  const saves: unknown[] = [
    { ok: false, code: 'CHANGED', version: V1 },
    { ok: true, version: V2 },
  ];
  const link = createFakeLink({}, { computer: { 'save-file-for-panel': () => saves.shift() } });
  const host = (...answers: unknown[]) => ({ link, dialogs: fakeDialogs(...answers) });
  assert.equal(await saveAs(host(null), '/w/Untitled-1.md', 'x'), null);
  assert.equal(await saveAs(host('  '), '/w/Untitled-1.md', 'x'), null);
  assert.equal(await saveAs(host('note.md', true), '/w/Untitled-1.md', 'x'), '/w/note.md');
  assert.deepEqual(link.callsOf('save-file-for-panel'), [
    ['/w/note.md', 'x', { create: true }],
    ['/w/note.md', 'x', { expectedVersion: V1 }],
  ]);
  saves.push({ ok: false, code: 'CHANGED', version: V1 });
  assert.equal(await saveAs(host('note.md', false), '/w/Untitled-1.md', 'x'), null);
  saves.push({ ok: true, version: V2 });
  assert.equal(await saveAs(host('~/n.md'), '/w/Untitled-1.md', 'x'), `${homedir()}/n.md`);
  saves.push({ ok: true, version: V2 });
  assert.equal(await saveAs(host('~'), '/w/Untitled-1.md', 'x'), homedir());
  const failing = host('/nowhere/n.md');
  saves.push({ ok: false, error: 'File does not exist' }, null);
  assert.equal(await saveAs(failing, '/w/Untitled-1.md', 'x'), null);
  const silent = host('n.md');
  assert.equal(await saveAs(silent, '/w/Untitled-1.md', 'x'), null);
  assert.deepEqual(
    [...failing.dialogs.notices, ...silent.dialogs.notices].map((notice) => notice.text),
    ['File does not exist', 'The file was not saved.'],
  );
});

test('a new untitled file opens in the editor of where the user is', async () => {
  const link = createFakeLink({}, { computer: { 'read-file-for-panel': gone } });
  const preferences = createPreferences(null);
  const opened: [string, unknown][] = [];
  const navigation = { open: (viewId: string, target: unknown) => opened.push([viewId, target]) };
  changeTabs(preferences, 'listed', (tabs) => showTab(tabs, tab('/w/Untitled-1.md')));
  await openUntitled({ link, navigation, preferences }, {}, '/w');
  await openUntitled({ link, navigation, preferences }, { projectId: 'p', folder: '/w' }, '/w');
  await openUntitled({ link, navigation, preferences }, { sessionId: 's' }, '/w');
  assert.deepEqual(opened, [
    ['files.listed-editor', { focusOn: { filePath: '/w/Untitled-2.md', panel: '1', untitled: '1' } }],
    ['files.editor', { projectId: 'p', folder: '/w', focusOn: { filePath: '/w/Untitled-1.md', panel: '1', untitled: '1' } }],
    ['files.session-file', { sessionId: 's', focusOn: { filePath: '/w/Untitled-1.md', panel: '1', untitled: '1' } }],
  ]);
});
