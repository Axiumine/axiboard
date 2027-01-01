// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Enter on a notification, what a device sent, and Send with its files.
import type { UserNotification } from '@axiboard/shared/notifications-model';
import assert from 'node:assert/strict';
import { mkdir, mkdtemp, readFile, rm, symlink, writeFile } from 'node:fs/promises';
import { homedir, tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import type { ViewDefinition } from '../../src/ui/contract';
import { VIEWS } from '../../src/views/alerts/index';
import { pickFiles } from '../../src/views/alerts/pick-files';
import { pathsIn, sendTo } from '../../src/views/alerts/send-view';
import { createFakeLink, type FakeLink, type FakeLinkOptions } from '../support/fake-link';
import type { Rendered } from '../support/render-view';
import { notice } from './screen';
import { fakeDialogs } from './support/fakes';
import { viewIn, wait } from './support/pick';
import { renderView } from './support/screens';

const view = (id: string): ViewDefinition => viewIn(VIEWS, id);
const size = { width: 120, height: 36 };
const counts = { unread: 1, read: 0, archived: 0 };
const note = (extra: Partial<UserNotification> = {}): UserNotification => ({ id: 1, sessionId: 's1', kind: 'finished', title: 'Done', body: 'Body', session: 'Fix', project: 'Web', count: 1, box: 'unread', createdAt: 0, lastAt: Date.now(), ...extra });

const centre = (items: readonly UserNotification[], { states = [], opened = true, options = {} }: { states?: unknown; opened?: boolean; options?: FakeLinkOptions } = {}, answers: Record<string, unknown> = {}): FakeLink =>
  createFakeLink({ 'get-notifications': { items, counts, more: false }, 'get-session-states': states, 'move-notifications': { counts }, ...answers }, { computer: { 'open-notification': { opened } }, ...options });

async function enter(link: FakeLink): Promise<Rendered> {
  const screen = await renderView(view('alerts.notifications'), {}, link, size);
  await screen.press('return');
  await screen.run(() => wait(20));
  return screen;
}

test('Enter reads a notification and opens its terminal while it runs, else its last messages', async () => {
  for (const [states, viewId] of [
    [[{ sessionId: 's1' }], 'terminal.live'],
    [[{ sessionId: 's1', exited: true }], 'sessions.chat'],
    [null, 'sessions.chat'],
  ] as const) {
    const link = centre([note()], { states });
    const screen = await enter(link);
    assert.deepEqual(link.callsOf('open-notification'), [[1]]);
    assert.deepEqual([screen.place().viewId, screen.place().target.sessionId], [viewId, 's1']);
    await screen.destroy();
  }
});

test('one whose session is gone says so, and one about no place says its words', async () => {
  const gone = await enter(centre([note()], { opened: false }));
  assert.equal(notice(gone), 'Its session is not in Axiboard any more.');
  assert.equal(gone.place().viewId, 'alerts.notifications');
  await gone.destroy();
  const about = await enter(centre([note({ sessionId: '', kind: 'agent', body: 'Quota is low' })], { opened: false }));
  assert.match(notice(about) ?? '', /Quota is low/);
});

test('"s" sends to the devices, where the engine can', async () => {
  const screen = await renderView(view('alerts.notifications'), {}, centre([note()]), size);
  await screen.press('s');
  assert.equal(screen.place().viewId, 'alerts.send');
  await screen.destroy();
  const without = await renderView(view('alerts.notifications'), {}, centre([note()], { options: { missing: ['get-send-targets'] } }), size);
  await without.press('s');
  assert.equal(without.place().viewId, 'alerts.notifications');
});

const files = [
  { id: 'a', name: 'one.txt', size: 1 },
  { id: 'b', name: 'two.txt', size: 2048 },
  { id: 'c', name: 'old.txt', size: 1, gone: true },
];

test('what a device sent opens in place of the list: its text to copy, its files to save', async () => {
  const folder = await mkdtemp(join(tmpdir(), 'axiboard-sent-'));
  const link = centre([note({ kind: 'sent', sessionId: '', title: 'From Phone', body: 'Take this', files })], {}, { 'list-folders': { path: folder, parent: null, folders: [] }, 'read-sent-file-chunk': { ok: true, size: 1, base64: 'eA==' } });
  const screen = await enter(link);
  assert.deepEqual(link.callsOf('move-notifications'), [[[1], 'read']]);
  const frame = await screen.frame();
  assert.match(frame, /From Phone[\s\S]*Take this[\s\S]*one\.txt · 1 KB[\s\S]*two\.txt · 2 KB[\s\S]*old\.txt · No longer available/);
  await screen.press('c');
  assert.match(notice(screen) ?? '', /clipboard|cannot copy/);
  // Of several, which one is asked; leaving the question saves nothing.
  await screen.press('s', 'escape');
  assert.equal(link.callsOf('list-folders').length, 0);
  await screen.press('s');
  await screen.type('two');
  await screen.press('return', 'return');
  await screen.run(() => wait(100));
  assert.equal(await readFile(join(folder, 'two.txt'), 'utf8'), 'x');
  await screen.press('s', 'return', 'return');
  await screen.run(() => wait(100));
  assert.equal(await readFile(join(folder, 'one.txt'), 'utf8'), 'x');
  await screen.press('escape');
  assert.match(await screen.frame(), /Unread 1/);
  await screen.destroy();
  await rm(folder, { recursive: true, force: true });
});

test('one read already is not moved; with no text and one file there is one thing to do', async () => {
  const folder = await mkdtemp(join(tmpdir(), 'axiboard-sent-'));
  const one = note({ kind: 'sent', sessionId: '', body: '', box: 'read', files: files.slice(0, 1) });
  const link = centre([one], {}, { 'list-folders': { path: folder, parent: null, folders: [] }, 'read-sent-file-chunk': { ok: true, size: 1, base64: 'eA==' } });
  const screen = await enter(link);
  assert.equal(link.callsOf('move-notifications').length, 0);
  await screen.press('c');
  assert.equal(notice(screen), undefined);
  await screen.press('s', 'return');
  await screen.run(() => wait(100));
  assert.equal(await readFile(join(folder, 'one.txt'), 'utf8'), 'x');
  await screen.destroy();
  const none = await enter(centre([note({ kind: 'sent', sessionId: '' })]));
  await none.press('s');
  assert.equal(none.hosts.dialogs.asked.get().length, 0);
  await rm(folder, { recursive: true, force: true });
});

const entry = (name: string, type: string) => ({ name, relativePath: name, type });

test('"Choose files…" walks the folders and ticks files', async () => {
  const folders: Record<string, unknown> = {
    '/top/home': { ok: true, entries: [entry('sub', 'directory'), entry('a.txt', 'file'), entry('pipe', 'other')] },
    '/top/home/sub': { ok: true, entries: [entry('b', 'file')] },
    '/top': { ok: false, error: 'no' },
    '/': { ok: true, entries: [] },
  };
  const computer = { 'list-project-directory': (folder: string) => folders[folder] ?? null };
  const link = createFakeLink({ 'list-folders': { path: '/top/home', parent: '/top', folders: [] } }, { computer });
  const dialogs = fakeDialogs('f:/top/home/a.txt', 'd:/top/home/sub', 'f:/top/home/sub/b', 'f:/top/home/sub/b', 'f:/top/home/sub/b', 'up', 'up', 'done');
  assert.deepEqual(await pickFiles(link, dialogs), ['/top/home/a.txt', '/top/home/sub/b']);
  // A folder that cannot be read is said, and the walk stays where it was.
  assert.deepEqual(dialogs.notices, ['/top cannot be read']);
  assert.deepEqual(dialogs.offered(), ['done', 'up', 'd:/top/home/sub', 'f:/top/home/a.txt']);
  const left = fakeDialogs();
  assert.equal(await pickFiles(link, left), null);
  link.answer('list-folders', { path: '/', parent: null, folders: [] });
  const root = fakeDialogs('done');
  assert.deepEqual(await pickFiles(link, root), []);
  assert.deepEqual(root.offered(), ['done']);
  link.answer('list-folders', { path: '/gone', parent: null, folders: [] });
  assert.equal(await pickFiles(link, fakeDialogs()), null);
});

test('a link is shown as what it leads to, and one that leads nowhere is not', async () => {
  const folder = await mkdtemp(join(tmpdir(), 'axiboard-pick-'));
  await mkdir(join(folder, 'inner'));
  await writeFile(join(folder, 'n.txt'), 'x');
  await symlink(join(folder, 'inner'), join(folder, 'to-folder'));
  await symlink(join(folder, 'n.txt'), join(folder, 'to-file'));
  const entries = ['to-folder', 'to-file', 'broken'].map((name) => entry(name, 'other'));
  const link = createFakeLink({ 'list-folders': { path: folder, parent: null, folders: [] } }, { computer: { 'list-project-directory': { ok: true, entries } } });
  const dialogs = fakeDialogs('done');
  await pickFiles(link, dialogs);
  assert.deepEqual(dialogs.offered(), ['done', 'up', `d:${join(folder, 'to-folder')}`, `f:${join(folder, 'to-file')}`]);
  await rm(folder, { recursive: true, force: true });
});

test('all devices unless some are picked; a path from the home folder, and each file once', () => {
  const targets = [
    { id: 'a', name: 'Phone', online: true, ready: true },
    { id: 'b', name: 'Old', online: true, ready: false },
  ];
  assert.deepEqual(sendTo({ 'to:a': true, 'to:b': true }, targets), ['a']);
  assert.deepEqual(pathsIn('~/x\n/y\n/y'), [join(homedir(), 'x'), '/y']);
});

test('Send says what cannot go, and adds the files walked to', async () => {
  const folder = await mkdtemp(join(tmpdir(), 'axiboard-send-'));
  await writeFile(join(folder, 'n.txt'), 'x');
  await mkdir(join(folder, 'inner'));
  const targets = [
    { id: 'a', name: 'Phone', online: false, ready: true },
    { id: 'b', name: 'Old', online: true, ready: false },
  ];
  const link = createFakeLink({ 'get-send-targets': targets, 'list-folders': { path: folder, parent: null, folders: [] }, 'upload-sent-file-chunk': { ok: true, file: { id: 'f1' } }, 'send-notification': { sent: 1 } }, { computer: { 'list-project-directory': { ok: true, entries: [entry('n.txt', 'file')] } } });
  const screen = await renderView(view('alerts.send'), {}, link, { width: 120, height: 50 });
  assert.match(await screen.frame(), /Old: Update the app to receive/);
  await screen.press('ctrl+o', 'escape');
  await screen.press('ctrl+o');
  await screen.type('n.txt');
  await screen.press('return');
  await screen.type('Done');
  await screen.press('return');
  await screen.run(() => wait(50));
  assert.match(await screen.frame(), /n\.txt · 1 KB/);
  await screen.press('ctrl+s');
  await screen.run(() => wait(100));
  assert.deepEqual(link.callsOf('send-notification'), [[{ to: 'all', text: '', files: ['f1'] }]]);
  await screen.press('tab');
  await screen.paste(['', join(folder, 'inner'), '/none/1', '/none/2', '/none/3', '/none/4', '/none/5'].join('\n'));
  await screen.run(() => wait(50));
  assert.match(await screen.frame(), /inner is a folder[\s\S]*1 cannot be read[\s\S]*and 2 more/);
  await screen.press('ctrl+s');
  await screen.run(() => wait(100));
  assert.match(notice(screen) ?? '', /inner is a folder/);
  assert.equal(link.callsOf('send-notification').length, 1);
  // With "All devices" off, the devices that can receive are picked one by one.
  await screen.press('tab', 'space');
  assert.match(await screen.frame(), /Phone[\s\S]*Offline: gets it when it connects/);
  await screen.destroy();
  await rm(folder, { recursive: true, force: true });
});
