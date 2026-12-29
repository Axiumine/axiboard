// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Save a copy: the files of a project, and what the engine prepares, written into a folder of this computer.
import assert from 'node:assert/strict';
import { mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { downloadItems, saveDownload, savePrepared } from '../../../src/views/files/download';
import { askDestination, folderOf, saveAsked, saveCopies } from '../../../src/views/files/save-copy';
import { createFakeLink } from '../../support/fake-link';
import { fakeDialogs, file, folder } from '../fixtures';

const made: string[] = [];
const temporary = async (): Promise<string> => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'axiboard-copy-'));
  made.push(dir);
  return dir;
};
after(async () => {
  for (const dir of made) await rm(dir, { recursive: true, force: true });
});

const piece = (text: string, more: object = {}) => ({ ok: true, size: text.length, modified: 1, base64: Buffer.from(text).toString('base64'), ...more });
const listing = (_root: string, rel: string) => ({
  ok: true,
  entries: rel === 'src' ? [file('src/a.ts'), folder('src/deep'), file('src/link', { type: 'other' })] : [file('src/deep/b.ts')],
});

test('the ticked files, and everything in a ticked folder', async () => {
  const link = createFakeLink({ 'list-project-directory': listing });
  const items = await downloadItems({ link, root: '/w' }, [folder('src'), file('src/a.ts'), file('README.md'), file('link', { type: 'other' })]);
  assert.deepEqual(items, [
    { relativePath: 'README.md', name: 'README.md', folders: [] },
    { relativePath: 'src/a.ts', name: 'a.ts', folders: ['src'] },
    { relativePath: 'src/deep/b.ts', name: 'b.ts', folders: ['src', 'deep'] },
  ]);
  await assert.rejects(downloadItems({ link, root: '/w', max: 1 }, [folder('src')]), /more than 1 files/);
  link.answer('list-project-directory', { ok: true });
  assert.deepEqual(await downloadItems({ link, root: '/w' }, [folder('src')]), []);
});

test('a copy is read piece by piece and writes over nothing', async () => {
  const destination = await temporary();
  await writeFile(path.join(destination, 'a.ts'), 'old');
  const link = createFakeLink({ 'read-project-file-chunk': (_root: string, _rel: string, offset: number) => ({ ...piece('hello'), base64: Buffer.from('hello'.slice(offset, offset + 2)).toString('base64') }) });
  const item = { relativePath: 'a.ts', name: 'a.ts', folders: [] };
  const target = await saveDownload(link, '/w', { item, destination });
  assert.equal(target, path.join(destination, 'a (2).ts'));
  assert.equal(await readFile(target, 'utf8'), 'hello');
  assert.equal(await readFile(path.join(destination, 'a.ts'), 'utf8'), 'old');
});

test('a copy that fails leaves nothing behind', async () => {
  const destination = await temporary();
  const item = { relativePath: 'b', name: 'b', folders: [] };
  let reads = 0;
  const changing = () => ({ ...piece('abcd'), modified: ++reads, base64: Buffer.from('ab').toString('base64') });
  const link = createFakeLink({ 'read-project-file-chunk': changing });
  await assert.rejects(saveDownload(link, '/w', { item, destination }), /changed while it was copied/);
  link.answer('read-project-file-chunk', { ok: true, size: 4 });
  await assert.rejects(saveDownload(link, '/w', { item, destination }), /could not be read to its end/);
  assert.deepEqual(await readdir(destination), []);
  link.answer('read-project-file-chunk', { ok: true });
  assert.equal(await readFile(await saveDownload(link, '/w', { item, destination }), 'utf8'), '');
  await assert.rejects(saveDownload(link, '/w', { item: { ...item, name: 'x/y' }, destination }), /ENOENT/);
});

test('a prepared file is saved and then let go', async () => {
  const destination = await temporary();
  const link = createFakeLink({ 'read-download-chunk': piece('log'), 'discard-download': { ok: true } });
  const target = await savePrepared(link, { ok: true, download: 'd1', name: '../job.log', size: 3 }, destination);
  assert.equal(target, path.join(destination, 'job.log'));
  assert.deepEqual(link.callsOf('discard-download'), [['d1']]);
  await assert.rejects(savePrepared(link, { ok: false, error: 'gone' }, destination), /gone/);
  link.answer('discard-download', () => Promise.reject(new Error('already gone')));
  await savePrepared(link, { ok: true, download: 'd2', name: 'x', size: 3 }, destination);
});

test('the folder to save in is asked, with ~ for the home folder', async () => {
  assert.equal(folderOf('~', '/home/x'), '/home/x');
  assert.equal(folderOf('~/a', '/home/x'), '/home/x/a');
  assert.equal(folderOf('b', '/home/x'), '/home/x/b');
  assert.equal(await askDestination(fakeDialogs(' /tmp/y ')), '/tmp/y');
  assert.equal(await askDestination(fakeDialogs('  ')), null);
  assert.equal(await askDestination(fakeDialogs(null)), null);
});

test('one prepared file is asked for, saved and said', async () => {
  const destination = await temporary();
  const link = createFakeLink({ 'read-download-chunk': piece('log'), 'discard-download': { ok: true } });
  const dialogs = fakeDialogs(destination, destination, null);
  await saveAsked({ link, dialogs }, () => Promise.resolve({ ok: true, download: 'd', name: 'job.log', size: 3 }));
  await saveAsked({ link, dialogs }, () => Promise.resolve({ ok: false, error: 'No log' }));
  await saveAsked({ link, dialogs }, () => assert.fail('not asked for'));
  assert.deepEqual(dialogs.notices, [
    { text: `Saved to ${path.join(destination, 'job.log')}`, kind: 'info' },
    { text: 'No log', kind: 'error' },
  ]);
});

test('Save a copy says how many files were saved, or why none', async () => {
  const destination = await temporary();
  const link = createFakeLink({ 'read-project-file-chunk': piece('x') });
  const dialogs = fakeDialogs(destination, destination, destination, null);
  const explorer = { link, dialogs, root: '/w' };
  await saveCopies(explorer, []);
  await saveCopies(explorer, [file('one')]);
  await saveCopies(explorer, [file('two'), file('three')]);
  link.answer('read-project-file-chunk', { ok: false, error: 'The file does not exist' });
  await saveCopies(explorer, [file('four')]);
  await saveCopies(explorer, [file('five')]);
  assert.deepEqual(
    dialogs.notices.map((notice) => notice.text),
    [`Saved 1 file to ${destination}`, `Saved 2 files to ${destination}`, 'The file does not exist'],
  );
});
