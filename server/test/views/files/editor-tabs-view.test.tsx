// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Several files open in tabs: switching, closing with its questions, unsaved text brought back and followed, untitled
// files, and what the palette offers from anywhere.
import { getTreeSitterClient } from '@opentui/core';
import assert from 'node:assert/strict';
import { homedir } from 'node:os';
import type { ReactNode } from 'react';
import { after, afterEach, test } from 'node:test';
import type { ViewTarget } from '../../../src/ui/contract';
import type { LiveSessions } from '../../../src/ui/live-sessions';
import { useStore } from '../../../src/ui/store';
import { FilesFront } from '../../../src/views/files/editor-front';
import { EDITOR_TABS, type Tab } from '../../../src/views/files/editor-tabs';
import { EditorTabsView } from '../../../src/views/files/editor-tabs-view';
import { createFakeLink, type FakeLink } from '../../support/fake-link';
import { createHosts, renderInShell, type Hosts, type Rendered } from '../../support/render-view';
import { PROJECT, V1, V2 } from '../fixtures';
import { answer, notice, pause, titleOfDialog } from '../screen';

after(() => getTreeSitterClient().destroy());

const shown = new Set<Rendered>();
afterEach(async () => {
  for (const screen of shown) await screen.destroy();
  shown.clear();
});

const text = (content: string) => ({ ok: true, previewType: 'text', content, version: V1 });
const gone = { ok: false, code: 'ENOENT' };

const engine = (computer: Record<string, unknown> = {}): FakeLink =>
  createFakeLink(
    { 'read-project-file': (_root: string, path: string) => text(`the ${path}`), 'save-project-file': { ok: true, version: V2 } },
    { computer: { 'watch-file': { ok: true }, 'unwatch-file': { ok: true }, 'get-file-change-base': { base: null }, 'read-file-for-panel': gone, 'save-file-for-panel': { ok: true, version: V2 }, ...computer } },
  );

const project: ViewTarget = { projectId: 'p1', folder: '/w' };
const at = (path: string, more: Record<string, string> = {}): ViewTarget => ({ ...project, focusOn: { path, ...more } });
const tab = (name: string, used: number, more: Partial<Tab> = {}): Tab => ({ path: `/w/${name}`, root: '/w', rel: name, used, pinned: false, ...more });

/** The editor as the shell draws it: with the target of the place on top. */
function Follow({ hosts }: Readonly<{ hosts: Hosts }>): ReactNode {
  const { top } = useStore(hosts.navigation.places);
  return <EditorTabsView target={top.target} focused />;
}

async function open(link: FakeLink, target: ViewTarget, tabs: readonly Tab[] = []) {
  const hosts = createHosts(link, 'files.editor', target);
  if (tabs.length) hosts.stores.preferences.set(EDITOR_TABS, { 'project:p1': tabs });
  const screen = await renderInShell(<Follow hosts={hosts} />, hosts, { width: 140 });
  shown.add(screen);
  await screen.settle();
  const goTo = (next: ViewTarget): Promise<void> => screen.run(() => hosts.navigation.navigation.open('files.editor', next));
  const kept = (): string[] => (hosts.stores.preferences.get(EDITOR_TABS)['project:p1'] ?? []).map((one) => one.path);
  const menu = async (id: string): Promise<void> => {
    await screen.press('alt+m');
    await answer(screen, id);
  };
  return { ...screen, goTo, kept, menu };
}

/** What the shell has read, with these projects. */
const dataOf = (projects: LiveSessions['projects']): LiveSessions => ({ projects, folders: [], live: {}, notices: { ready: new Set(), attention: new Set() }, confirmations: [], loading: false, error: null, reload: () => {} });

test('each file has its tab, keeps its own text, and back and forward go between them', async () => {
  const screen = await open(engine(), at('a.txt'));
  await screen.type('X');
  await screen.goTo(at('b.txt'));
  assert.match(await screen.frame(), /● a\.txt[\s\S]*b\.txt[\s\S]*the b\.txt/);
  await screen.press('ctrl+pageup');
  assert.match(await screen.frame(), /Xthe a\.txt/);
  await screen.press('ctrl+pagedown');
  assert.match(await screen.frame(), /the b\.txt/);
  await screen.press('alt+-');
  assert.match(await screen.frame(), /Xthe a\.txt/);
  await screen.press('alt+=');
  assert.match(await screen.frame(), /the b\.txt/);
  await screen.press('alt+=');
  assert.equal(notice(screen), 'Nothing to go forward to');
  await screen.press('alt+-', 'alt+-', 'alt+-', 'alt+-');
  assert.equal(notice(screen), 'Nothing to go back to');
  await screen.press('alt+o');
  assert.equal(titleOfDialog(screen), 'Open files');
  await answer(screen, '/w/b.txt');
  assert.match(await screen.frame(), /the b\.txt/);
  await screen.press('alt+o');
  await answer(screen, null);
  await screen.click('a.txt');
  assert.match(await screen.frame(), /Xthe a\.txt/);
  assert.deepEqual(screen.kept(), ['/w/a.txt', '/w/b.txt']);
});

test('closing asks about unsaved changes: Cancel keeps, Don’t Save drops, Save writes', async () => {
  const link = engine();
  const screen = await open(link, at('a.txt'));
  await screen.type('X');
  await screen.press('alt+w');
  assert.equal(titleOfDialog(screen), 'Do you want to save the changes you made to a.txt?');
  await answer(screen, 'cancel');
  assert.deepEqual(screen.kept(), ['/w/a.txt']);
  await screen.goTo(at('b.txt'));
  await screen.type('Y');
  await screen.press('alt+w');
  await answer(screen, 'save');
  assert.equal(link.callsOf('save-project-file').length, 1);
  assert.deepEqual(screen.kept(), ['/w/a.txt']);
  await screen.press('alt+w');
  await answer(screen, 'discard');
  assert.deepEqual(screen.kept(), []);
  assert.match(await screen.frame(), /Choose a file in Files\./);
  await screen.press('escape', 'alt+w');
});

test('the menu of a tab closes others, those to the right, the saved ones or all, and pins', async () => {
  const screen = await open(engine(), at('d.txt'), [tab('a.txt', 1), tab('b.txt', 2), tab('c.txt', 3)]);
  await screen.menu('pin');
  assert.match(await screen.frame(), /★ d\.txt/);
  await screen.press('alt+p');
  assert.doesNotMatch(await screen.frame(), /★/);
  await screen.goTo(at('b.txt'));
  await screen.menu('close-right');
  assert.deepEqual(screen.kept(), ['/w/d.txt', '/w/a.txt', '/w/b.txt']);
  await screen.menu('close-others');
  assert.deepEqual(screen.kept(), ['/w/b.txt']);
  await screen.goTo(at('a.txt'));
  await screen.type('X');
  await screen.menu('close-saved');
  assert.deepEqual(screen.kept(), ['/w/a.txt']);
  await screen.menu('close-all');
  assert.equal(titleOfDialog(screen), 'Close the open tab?');
  await answer(screen, false);
  await screen.goTo(at('b.txt'));
  await screen.menu('close-all');
  assert.equal(titleOfDialog(screen), 'Close all 2 tabs?');
  await answer(screen, true);
  await answer(screen, 'cancel');
  assert.deepEqual(screen.kept(), ['/w/a.txt', '/w/b.txt']);
});

test('the path is copied, and the file is shown in the tree', async () => {
  const screen = await open(engine(), at('a.txt'));
  await screen.menu('copy-path');
  await screen.menu('copy-relative');
  await screen.menu('reveal');
  assert.deepEqual(screen.hosts.navigation.places.get().top, { viewId: 'files.tree', target: { projectId: 'p1', folder: '/w', focusOn: { path: 'a.txt' } }, fromView: true });
});

test('tabs come back after a restart, with their unsaved text; one whose file moved on says so', async () => {
  const link = engine({ 'draft-get': (path: string) => (path === '/w/a.txt' ? { content: 'mine a', base: 'the a.txt' } : { content: 'mine b', base: 'old' }), 'list-drafts': [{ filePath: '/w/a.txt' }, { filePath: '/w/b.txt' }] });
  const screen = await open(link, project, [tab('b.txt', 1), tab('a.txt', 2, { line: 1, column: 3 })]);
  assert.match(await screen.frame(), /● b\.txt[\s\S]*● a\.txt[\s\S]*● Not saved[\s\S]*mine a/);
  assert.match(await screen.frame(), /Ln 1, Col 3/);
  await screen.press('ctrl+pageup');
  assert.match(await screen.frame(), /Changed on disk[\s\S]*mine b/);
  // A write that changed nothing does not answer the question.
  await screen.run(() => link.emit('file-changed', '/w/b.txt'));
  assert.match(await screen.frame(), /Changed on disk[\s\S]*mine b/);
});

test('tabs not read yet close with their questions: their drafts are saved or dropped', async () => {
  const drafts: Record<string, unknown> = { '/w/b.txt': { content: 'mine b', base: 'the b.txt' }, '/w/c.txt': { content: 'mine c', base: 'the c.txt' } };
  const link = engine({ 'draft-get': (path: string) => drafts[path] ?? null, 'list-drafts': [{ filePath: '/w/b.txt' }, { filePath: '/w/c.txt' }] });
  const screen = await open(link, at('a.txt'), [tab('b.txt', 1), tab('c.txt', 2)]);
  await screen.menu('close-all');
  await answer(screen, true);
  await answer(screen, 'save');
  assert.deepEqual(link.callsOf('save-project-file'), [['/w', 'b.txt', 'mine b', V1]]);
  await answer(screen, 'discard');
  assert.deepEqual(screen.kept(), []);
  assert.deepEqual(link.callsOf('draft-remove'), [
    ['/w/b.txt', { content: 'mine b' }],
    ['/w/c.txt', { content: 'the c.txt' }],
  ]);
});

test('Close All writes the kind of line end picked in a tab not read yet', async () => {
  const draft = { content: 'the b.txt\r\n', base: 'the b.txt', eolChosen: true };
  const link = engine({ 'draft-get': (path: string) => (path === '/w/b.txt' ? draft : null), 'list-drafts': [{ filePath: '/w/b.txt' }] });
  const screen = await open(link, at('a.txt'), [tab('b.txt', 1)]);
  await screen.menu('close-all');
  await answer(screen, true);
  await answer(screen, 'save');
  assert.deepEqual(link.callsOf('save-file-for-panel'), [['/w/b.txt', 'the b.txt\r\n', { expectedVersion: V1, eolChosen: true }]]);
  assert.deepEqual(screen.kept(), []);
});

test('saving a draft of a file that changed asks, and keeps the tab when the answer is to keep', async () => {
  const link = createFakeLink(
    { 'read-project-file': (_root: string, path: string) => text(`new ${path}`), 'save-project-file': { ok: false, code: 'CHANGED', version: V2 } },
    { computer: { 'draft-get': (path: string) => (path === '/w/b.txt' ? { content: 'mine', base: 'old' } : null), 'list-drafts': [{ filePath: '/w/b.txt' }, { filePath: '/w/c.txt' }], 'get-file-change-base': { base: null } } },
  );
  const screen = await open(link, at('a.txt'), [tab('b.txt', 1), tab('c.txt', 2)]);
  await screen.goTo(at('a.txt'));
  await screen.menu('close-others');
  await answer(screen, 'save');
  await answer(screen, 'keep');
  assert.deepEqual(screen.kept(), ['/w/b.txt', '/w/c.txt', '/w/a.txt']);
  // Leaving the question keeps the tabs too.
  await screen.menu('close-others');
  await answer(screen, null);
});

test('a tab whose draft went meanwhile closes as saved', async () => {
  const link = engine({ 'list-drafts': [{ filePath: '/w/b.txt' }] });
  const screen = await open(link, at('a.txt'), [tab('b.txt', 1)]);
  await screen.menu('close-others');
  await answer(screen, 'save');
  assert.deepEqual(screen.kept(), ['/w/a.txt']);
});

test('a tab brought back whose file is gone goes without a word; one asked for says so', async () => {
  const link = createFakeLink({ 'read-project-file': (_root: string, path: string) => (path === 'gone.txt' ? gone : text(`the ${path}`)) }, { computer: { 'get-file-change-base': { base: null } } });
  const screen = await open(link, project, [tab('a.txt', 1), tab('gone.txt', 2)]);
  await pause(screen, 100);
  assert.deepEqual(screen.kept(), ['/w/a.txt']);
  await screen.goTo(at('gone.txt'));
  assert.match(await screen.frame(), /The file is not there any more\./);
  await screen.press('alt+w');
  assert.deepEqual(screen.kept(), ['/w/a.txt']);
});

test('a new untitled file is written, kept as a draft, and saved where it is said', async () => {
  const link = engine();
  const screen = await open(link, at('a.txt'));
  await screen.press('alt+n');
  assert.match(await screen.frame(), /Untitled-1\.md/);
  await screen.type('hi');
  await screen.press('ctrl+s');
  assert.equal(titleOfDialog(screen), 'Save As');
  await answer(screen, null);
  await screen.press('ctrl+s');
  await answer(screen, '/w/new.md');
  assert.deepEqual(link.callsOf('save-file-for-panel'), [['/w/new.md', 'hi', { create: true }]]);
  assert.equal(notice(screen), 'Saved');
  assert.deepEqual(screen.kept(), ['/w/a.txt', '/w/new.md']);
});

test('an untitled file closed with its text saves through the same question', async () => {
  const draft = { content: 'kept', base: '' };
  const link = engine({ 'draft-get': (path: string) => (path.endsWith('Untitled-1.md') ? draft : null), 'list-drafts': [{ filePath: '/w/Untitled-1.md' }] });
  const untitled: Tab = { path: '/w/Untitled-1.md', anyPath: true, untitled: true, pinned: false, used: 1 };
  const screen = await open(link, at('a.txt'), [untitled]);
  await screen.menu('close-others');
  await answer(screen, 'save');
  await answer(screen, null);
  assert.deepEqual(screen.kept(), ['/w/Untitled-1.md', '/w/a.txt']);
  await screen.menu('close-others');
  await answer(screen, 'save');
  await answer(screen, '/w/kept.md');
  assert.deepEqual(screen.kept(), ['/w/a.txt']);
});

test('a draft changed by another window is followed, and one saved there is read again', async () => {
  const link = engine();
  const screen = await open(link, at('a.txt'));
  const heard = (change: object): Promise<void> => screen.run(() => link.emit('draft-changed', change));
  await heard({ filePath: '/w/a.txt', state: 'dirty', content: 'from there', base: 'the a.txt' });
  assert.match(await screen.frame(), /● Not saved[\s\S]*from there/);
  await heard({ filePath: '/w/other', state: 'dirty', content: 'no' });
  await heard({ filePath: '/w/a.txt', state: 'dirty', content: 'from there' });
  await heard({ filePath: '/w/a.txt', state: 'clean', content: 'the a.txt' });
  assert.match(await screen.frame(), /the a\.txt/);
  assert.doesNotMatch(await screen.frame(), /Not saved/);
});

test('a draft that cannot be kept is said, and then leaving asks', async () => {
  const link = engine({ 'draft-set': { ok: false, error: 'disk full' } });
  const screen = await open(link, at('a.txt'));
  await screen.type('X');
  await pause(screen, 700);
  assert.equal(notice(screen), 'Axiboard could not keep a copy of your unsaved changes (disk full). Save the file.');
  // The tab, the line over the text and the status line go on saying it.
  assert.match(await screen.frame(), /● a\.txt \(no copy\)[\s\S]*● Not saved, no copy kept[\s\S]*NO COPY KEPT/);
  await screen.run(() => screen.hosts.navigation.navigation.open('files.tree', project));
  assert.equal(titleOfDialog(screen), 'Leave without saving?');
  await answer(screen, false);
  link.answer('draft-set', { ok: true });
  await screen.type('Y');
  await pause(screen, 700);
  assert.doesNotMatch(await screen.frame(), /no copy|NO COPY/);
});

test('another window’s change while something typed here waits is held until the user says which stays', async () => {
  const link = engine();
  const screen = await open(link, at('a.txt'));
  // Written on the file's text: the other window saw nothing typed here, written or not.
  const heard = (content: string): Promise<void> => screen.run(() => link.emit('draft-changed', { filePath: '/w/a.txt', state: 'dirty', content, base: 'the a.txt', over: 'the a.txt' }));
  await screen.type('X');
  await heard('theirs');
  assert.match(await screen.frame(), /● a\.txt \(no copy\)[\s\S]*Changed in another window\. ctrl\+l[\s\S]*Xthe a\.txt[\s\S]*NO COPY KEPT/);
  await screen.press('ctrl+l');
  assert.equal(titleOfDialog(screen), 'This file changed in another window');
  await answer(screen, 'compare');
  assert.match(await screen.frame(), /theirs/);
  await screen.press('escape');
  assert.doesNotMatch(await screen.frame(), /theirs/);
  // A save asks first, and with no answer nothing is saved.
  await screen.press('ctrl+s');
  await answer(screen, null);
  assert.equal(link.callsOf('save-project-file').length, 0);
  await screen.press('ctrl+s');
  await answer(screen, 'mine');
  assert.equal(link.callsOf('save-project-file')[0]?.[2], 'Xthe a.txt');
  assert.doesNotMatch(await screen.frame(), /Changed in another window/);
  await screen.type('Y');
  await heard('brought over');
  await screen.press('ctrl+l');
  await answer(screen, 'theirs');
  assert.match(await screen.frame(), /brought over/);
  assert.doesNotMatch(await screen.frame(), /Changed in another window|XYthe/);
});

test('a line asked again of a file already open is gone to again', async () => {
  const link = engine();
  link.answer('read-project-file', text('one\ntwo\nthree'));
  const screen = await open(link, at('a.txt', { line: '3' }));
  await screen.press('up', 'up');
  assert.match(await screen.frame(), /Ln 1, Col 1/);
  await screen.goTo(at('a.txt', { line: '3' }));
  assert.match(await screen.frame(), /Ln 3, Col 1/);
});

test('Go Back leads from a picture too, which keeps no place of its own', async () => {
  const link = engine();
  link.answer('read-project-file', (_root: string, path: string) => (path === 'p.png' ? { ok: true, previewType: 'image' } : text(`the ${path}`)));
  link.answer('list-project-directory', { ok: true });
  const screen = await open(link, at('a.txt'), [tab('p.png', 1)]);
  await screen.press('alt+o');
  await answer(screen, '/w/p.png');
  assert.match(await screen.frame(), /The terminal cannot show this file\./);
  await screen.press('alt+-');
  assert.match(await screen.frame(), /the a\.txt/);
});

test('an untitled file on screen closes once it is saved where it is said', async () => {
  const link = engine();
  const screen = await open(link, at('a.txt'));
  await screen.press('alt+n');
  await screen.type('hi');
  await screen.press('alt+w');
  await answer(screen, 'save');
  await answer(screen, null);
  assert.deepEqual(screen.kept(), ['/w/a.txt', '/w/Untitled-1.md']);
  await screen.press('alt+w');
  await answer(screen, 'save');
  await answer(screen, '/w/kept.md');
  assert.deepEqual(link.callsOf('save-file-for-panel'), [['/w/kept.md', 'hi', { create: true }]]);
  assert.deepEqual(screen.kept(), ['/w/a.txt']);
});

test('several files asked at once all get tabs, the one named in front', async () => {
  const link = engine({ 'read-file-for-panel': { ok: true, previewType: 'text', content: 'x', version: V1 } });
  const screen = await open(link, at('a.txt'));
  await screen.goTo({ ...project, focusOn: { path: 'b.txt', also: JSON.stringify(['/w/c.txt', 4]) } });
  assert.deepEqual(screen.kept(), ['/w/a.txt', '/w/c.txt', '/w/b.txt']);
  assert.match(await screen.frame(), /the b\.txt/);
});

test('with no file and no tab the view says so, and offers a new one', async () => {
  const screen = await open(engine(), project);
  assert.match(await screen.frame(), /Choose a file in Files\./);
  await screen.press('alt+n');
  assert.match(await screen.frame(), /Untitled-1\.md/);
});

test('the palette offers a new untitled file and the files with unsaved changes, from anywhere', async () => {
  const link = engine();
  const hosts = createHosts(link, 'files.listed', {});
  const data = dataOf([{ ...PROJECT, root: '/w' }]);
  const screen = await renderInShell(<FilesFront target={{ projectId: 'p1' }} data={data} />, hosts);
  shown.add(screen);
  const run = (id: string): Promise<void> =>
    screen.run(() =>
      hosts.stores.commands.offered
        .get()
        .flat()
        .find((command) => command.id === id)
        ?.run(),
    );
  await run('new-untitled-file');
  assert.equal(screen.place().viewId, 'files.editor');
  await run('unsaved-files');
  assert.equal(notice(screen), 'No file has unsaved changes');
  link.answer('list-drafts', [{ filePath: '/w/a', exists: true }, { filePath: '/w/b' }, { filePath: '/w/c', unreachable: true }]);
  await run('unsaved-files');
  assert.equal(titleOfDialog(screen), 'Unsaved changes');
  await answer(screen, null);
  await run('unsaved-files');
  await answer(screen, '/w/b');
  assert.deepEqual(screen.place(), { viewId: 'files.listed-editor', target: { focusOn: { filePath: '/w/b', panel: '1' } } });
  link.answer('list-drafts', () => Promise.reject(new Error('no drafts')));
  await run('unsaved-files');
  assert.equal(notice(screen), 'no drafts');
  await run('new-untitled-file');
  assert.equal(notice(screen), 'no drafts');
});

test('with no folder, a new file goes beside the one on screen, else in the home folder', async () => {
  const link = engine();
  const beside = createHosts(link, 'files.listed-editor', { focusOn: { filePath: '/w/a.md', panel: '1' } });
  link.answer('read-file-for-panel', (path: string) => (path === '/w/a.md' ? { ok: true, previewType: 'text', content: 'x', version: V1 } : gone));
  const first = await renderInShell(<Follow hosts={beside} />, beside, { width: 140 });
  shown.add(first);
  await first.settle();
  await first.press('alt+n');
  assert.deepEqual(first.place().target.focusOn, { filePath: '/w/Untitled-1.md', panel: '1', untitled: '1' });
  const none = createHosts(engine(), 'files.listed-editor', {});
  const second = await renderInShell(<Follow hosts={none} />, none, { width: 140 });
  shown.add(second);
  await second.settle();
  await second.press('alt+n');
  assert.equal(second.place().target.focusOn?.filePath, `${homedir()}/Untitled-1.md`);
  const front = createHosts(engine(), 'files.listed', {});
  const third = await renderInShell(<FilesFront target={{}} data={dataOf([])} />, front);
  shown.add(third);
  await third.run(() =>
    front.stores.commands.offered
      .get()
      .flat()
      .find((command) => command.id === 'new-untitled-file')
      ?.run(),
  );
  assert.equal(third.place().target.focusOn?.filePath, `${homedir()}/Untitled-1.md`);
});

test('the kept text of a file that is gone is saved by making it again', async () => {
  const link = createFakeLink(
    { 'read-project-file': (_root: string, path: string) => (path === 'b.txt' ? gone : text(`the ${path}`)), 'create-project-entry': { ok: true }, 'save-project-file': { ok: true, version: V2 } },
    { computer: { 'draft-get': (path: string) => (path === '/w/b.txt' ? { content: 'mine', base: 'old' } : null), 'list-drafts': [{ filePath: '/w/b.txt' }], 'get-file-change-base': { base: null } } },
  );
  const screen = await open(link, at('a.txt'), [tab('b.txt', 1)]);
  await screen.menu('close-others');
  await answer(screen, 'save');
  assert.equal(link.callsOf('create-project-entry').length, 1);
  assert.deepEqual(screen.kept(), ['/w/a.txt']);
});

test('closing all with nothing unsaved says so, and the list of open files names one of no folder by its path', async () => {
  const screen = await open(engine(), at('a.txt'), [{ path: '/n/z.txt', used: 1, pinned: false }]);
  await screen.menu('close-all');
  const asked = screen.hosts.dialogs.asked.get()[0];
  assert.equal(asked?.kind === 'confirm' ? asked.text : '', 'No tab has unsaved changes.');
  await answer(screen, false);
  await screen.menu('open-files');
  assert.match(JSON.stringify(screen.hosts.dialogs.asked.get()[0]), /"detail":"\/n\/z\.txt"/);
  await answer(screen, null);
});

test('tabs of files outside the projects come to the front as they were opened', async () => {
  const link = engine();
  link.answer('read-listed-file', (path: string) => (path === '/n/u.md' ? gone : text('listed')));
  const screen = await open(link, { focusOn: { filePath: '/n/a.md', also: '{}' } });
  await screen.goTo({ focusOn: { filePath: '/n/u.md', untitled: '1' } });
  const shown = () => screen.hosts.navigation.places.get().top.target.focusOn;
  await screen.press('ctrl+pageup');
  assert.deepEqual(shown(), { filePath: '/n/a.md' });
  await screen.press('ctrl+pagedown');
  assert.deepEqual(shown(), { filePath: '/n/u.md', untitled: '1' });
});

test('what is typed while a file saved in another window is read again is not written over', async () => {
  const link = engine();
  const screen = await open(link, at('a.txt'));
  const held = Promise.withResolvers<unknown>();
  link.answer('read-project-file', () => held.promise);
  await screen.run(() => link.emit('draft-changed', { filePath: '/w/a.txt', state: 'clean', content: 'the a.txt' }));
  await screen.type('z');
  await screen.run(() => held.resolve(text('the a.txt')));
  assert.match(await screen.frame(), /Changed on disk[\s\S]*zthe a\.txt/);
});

test('with the side bar on another project, a new file is made in that one', async () => {
  const data = dataOf([
    { ...PROJECT, root: '/w' },
    { ...PROJECT, id: 'p2', name: 'Other', root: '/other' },
  ]);
  const hosts = createHosts(engine(), 'files.listed', {});
  const screen = await renderInShell(<FilesFront target={{ projectId: 'p1' }} where={{ projectId: 'p2' }} data={data} />, hosts);
  shown.add(screen);
  await screen.run(() =>
    hosts.stores.commands.offered
      .get()
      .flat()
      .find((command) => command.id === 'new-untitled-file')
      ?.run(),
  );
  assert.deepEqual([screen.place().viewId, screen.place().target.projectId, screen.place().target.focusOn?.filePath], ['files.editor', 'p2', '/other/Untitled-1.md']);
});
