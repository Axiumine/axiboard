// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Files that go and come: sent to devices, saved from them, attached to a session.
import { viewIn } from './support/pick';
import { SENT_PIECE_BYTES } from '@axiboard/shared/send-model';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { VIEWS } from '../../src/views/alerts/index';
import type { ViewDefinition } from '../../src/ui/contract';
import { unsavedOf } from '../../src/ui/unsaved';
import { pathsIn, sendTo } from '../../src/views/alerts/send-view';
import { downloadFile, localFile, uploadFile } from '../../src/views/alerts/sent-files';
import { attachFile } from '../../src/views/sessions/attach';
import { createFakeLink } from '../support/fake-link';
import { renderView } from './support/screens';
import { fakeDialogs } from './support/fakes';

const view = (id: string): ViewDefinition => viewIn(VIEWS, id);
const folderWith = async (files: Record<string, string | Buffer>): Promise<string> => {
  const folder = await mkdtemp(join(tmpdir(), 'axiboard-transfers-'));
  for (const [name, content] of Object.entries(files)) await writeFile(join(folder, name), content);
  return folder;
};

test('a file goes up a piece at a time, and a refused one is forgotten', async () => {
  const folder = await folderWith({ big: Buffer.alloc(SENT_PIECE_BYTES + 3, 1), empty: '' });
  const file = await localFile(join(folder, 'big'));
  const link = createFakeLink({ 'upload-sent-file-chunk': (_name: unknown, piece: { last?: boolean }) => (piece.last ? { ok: true, file: { id: 'f1' } } : { ok: true }) });
  assert.equal(await uploadFile(link, file), 'f1');
  assert.equal(link.callsOf('upload-sent-file-chunk').length, 2);
  assert.equal(await uploadFile(link, await localFile(join(folder, 'empty'))), 'f1');
  const refused = createFakeLink({ 'upload-sent-file-chunk': (_name: unknown, piece: { abort?: boolean }) => (piece.abort ? Promise.reject(new Error('gone')) : { ok: false, error: 'full' }) });
  await assert.rejects(uploadFile(refused, file), /full/);
  assert.equal(refused.callsOf('upload-sent-file-chunk').length, 2);
  const forgetful = createFakeLink({ 'upload-sent-file-chunk': { ok: true } });
  await assert.rejects(uploadFile(forgetful, file), /did not take/);
  await assert.rejects(uploadFile(forgetful, { ...file, size: file.size + SENT_PIECE_BYTES * 2 }), /changed while/);
  assert.match((await localFile(folder)).problem, /is a folder: send its files/);
  assert.match((await localFile(join(folder, 'none'))).problem, /none cannot be read/);
  assert.match((await localFile('big')).problem, /not a whole path/);
  assert.equal(file.problem, '');
  await rm(folder, { recursive: true, force: true });
});

test('a file sent here is saved, never over another', async () => {
  const folder = await folderWith({});
  const content = Buffer.from('hello');
  const link = createFakeLink({ 'read-sent-file-chunk': (_id: unknown, offset: number) => ({ ok: true, size: content.length, base64: content.subarray(offset, offset + 3).toString('base64') }) });
  const target = await downloadFile(link, { id: 'f', name: '../a.txt', size: 5 }, folder);
  assert.equal(target, join(folder, 'a.txt'));
  assert.equal(await readFile(target, 'utf8'), 'hello');
  await assert.rejects(downloadFile(link, { id: 'f', name: 'a.txt', size: 5 }, folder), /EEXIST/);
  const empty = createFakeLink({ 'read-sent-file-chunk': { ok: true, base64: '' } });
  await downloadFile(empty, { id: 'f', name: 'e', size: 0 }, folder);
  const broken = createFakeLink({ 'read-sent-file-chunk': { ok: true } });
  await assert.rejects(downloadFile(broken, { id: 'f', name: 'b', size: 1 }, folder), /could not be read/);
  await assert.rejects(readFile(join(folder, 'b')), /ENOENT/);
  await rm(folder, { recursive: true, force: true });
});

test('who gets it, and the files, as the form says', () => {
  const targets = [
    { id: 'a', name: 'Phone', online: true, ready: true },
    { id: 'b', name: 'Laptop', online: false, ready: true },
  ];
  assert.equal(sendTo({ all: true }, targets), 'all');
  assert.deepEqual(sendTo({ 'to:b': true }, targets), ['b']);
  assert.deepEqual(pathsIn(' /a \n\n/b'), ['/a', '/b']);
});

const targets = [{ id: 'a', name: 'Phone', online: true, ready: true }];

test('a text and a file are sent to the devices chosen', async () => {
  const folder = await folderWith({ 'n.txt': 'x' });
  const link = createFakeLink({ 'get-send-targets': targets, 'upload-sent-file-chunk': { ok: true, file: { id: 'f1' } }, 'send-notification': { sent: 1 } });
  const screen = await renderView(view('alerts.send'), {}, link, { width: 100, height: 40 });
  await screen.press('ctrl+s');
  assert.equal(link.callsOf('send-notification').length, 0);
  await screen.type('Look');
  await screen.press('tab');
  await screen.type(join(folder, 'n.txt'));
  await screen.press('ctrl+s');
  await screen.run(() => new Promise((resolve) => setTimeout(resolve, 100)));
  assert.deepEqual(link.callsOf('send-notification'), [[{ to: 'all', text: 'Look', files: ['f1'] }]]);
  assert.match(await screen.frame(), /Sent to 1 device/);
  link.answer('send-notification', { error: 'no' });
  await screen.press('ctrl+s');
  await screen.run(() => new Promise((resolve) => setTimeout(resolve, 100)));
  link.answer('send-notification', { sent: 2 });
  await screen.press('ctrl+s');
  await screen.run(() => new Promise((resolve) => setTimeout(resolve, 100)));
  assert.match(await screen.frame(), /Sent to 2 devices/);
  await screen.press('escape');
  await screen.destroy();
  const alone = await renderView(view('alerts.send'), {}, createFakeLink({ 'get-send-targets': [] }), { width: 100, height: 30 });
  assert.match(await alone.frame(), /No device is paired yet/);
  await alone.destroy();
  await rm(folder, { recursive: true, force: true });
});

const sent = {
  id: 1,
  sessionId: '',
  kind: 'sent',
  title: 'From Phone',
  body: 'Here',
  session: '',
  project: null,
  count: 1,
  box: 'unread',
  createdAt: 0,
  lastAt: Date.now(),
  files: [
    { id: 'f', name: 'p.txt', size: 1 },
    { id: 'g', name: 'old', size: 1, gone: true },
  ],
};

test('the files of a notification are saved in a folder', async () => {
  const folder = await folderWith({});
  const link = createFakeLink({
    'get-notifications': { items: [sent], counts: { unread: 1, read: 0, archived: 0 }, more: false },
    'list-folders': { path: folder, parent: null, folders: [] },
    'read-sent-file-chunk': { ok: true, size: 1, base64: 'eA==' },
  });
  const screen = await renderView(view('alerts.notifications'), {}, link, { width: 120, height: 30 });
  await screen.press('d', 'escape');
  await screen.press('d', 'return');
  await screen.run(() => new Promise((resolve) => setTimeout(resolve, 100)));
  assert.equal(await readFile(join(folder, 'p.txt'), 'utf8'), 'x');
  assert.match(await screen.frame(), /Saved 1 file in/);
  await screen.destroy();
  await rm(folder, { recursive: true, force: true });
});

test('a file is attached to a session and its path pasted', async () => {
  const folder = await folderWith({ 'shot.png': 'png', empty: '', huge: Buffer.alloc(8 * 1024 * 1024 + 1) });
  const link = createFakeLink({ 'save-session-attachment': { ok: true, path: '/data/shot.png' }, 'get-session-states': [{ sessionId: 's1' }], 'terminal-input': null });
  for (const path of [null, join(folder, 'empty'), join(folder, 'huge')]) await attachFile(link, fakeDialogs(path), 's1');
  assert.equal(link.calls.length, 0);
  const dialogs = fakeDialogs(join(folder, 'shot.png'));
  await attachFile(link, dialogs, 's1');
  assert.deepEqual(link.callsOf('save-session-attachment'), [['s1', 'shot.png', Buffer.from('png').toString('base64')]]);
  assert.deepEqual(link.callsOf('terminal-input'), [['s1', '\x1b[200~/data/shot.png\x1b[201~']]);
  assert.match(dialogs.notices[0] ?? '', /Attached shot\.png/);
  const lost = createFakeLink({ 'save-session-attachment': { ok: true } });
  const told = fakeDialogs(join(folder, 'shot.png'));
  await attachFile(lost, told, 's1');
  assert.match(told.notices[0] ?? '', /did not save/);
  await rm(folder, { recursive: true, force: true });
});

test('what is written to send counts as not saved until it went', async () => {
  const link = createFakeLink({ 'get-send-targets': targets, 'send-notification': { sent: 1 } });
  const screen = await renderView(view('alerts.send'), {}, link, { width: 100, height: 40 });
  assert.deepEqual(unsavedOf(screen.hosts.unsaved), []);
  await screen.type('Look');
  assert.deepEqual(unsavedOf(screen.hosts.unsaved), ['what you wrote to send']);
  await screen.press('ctrl+s');
  await screen.run(() => new Promise((resolve) => setTimeout(resolve, 100)));
  assert.equal(link.callsOf('send-notification').length, 1);
  assert.deepEqual(unsavedOf(screen.hosts.unsaved), []);
  await screen.destroy();
});
