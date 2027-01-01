// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The files that go with a message: paths as they are written and dropped, pictures as they are pasted.
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { droppedFiles, fullPath, pastedPicture, pathsIn, pickFile, shellWords } from '../../src/views/sessions/chat-files';
import { png } from '../support/png';
import { createFakeLink } from '../support/fake-link';
import { fakeDialogs } from './support/fakes';

const isTyped = (value: unknown): value is (text: string) => unknown => typeof value === 'function';

test('the list of a draft, and nothing of one that cannot be read', () => {
  assert.deepEqual(pathsIn('["/a",1,"/b"]'), ['/a', '/b']);
  assert.deepEqual(pathsIn(''), []);
  assert.deepEqual(pathsIn('{"a":1}'), []);
  assert.deepEqual(pathsIn('['), []);
});

test('a path as it is written', () => {
  assert.equal(fullPath('~/x', '/w'), join(homedir(), 'x'));
  assert.equal(fullPath('~', '/w'), homedir());
  assert.equal(fullPath('/a/b', '/w'), '/a/b');
  assert.equal(fullPath('src/a', '/w'), '/w/src/a');
  assert.equal(fullPath('a', ''), join(homedir(), 'a'));
  assert.equal(fullPath('file:///tmp/a%20b', ''), '/tmp/a b');
  assert.equal(fullPath('file:///%', '/w'), '/w/file:/%');
});

test('the words of a dropped line, with quotes and backslashes', () => {
  assert.deepEqual(shellWords(`/a\\ b '/c d' "/e'f" '/g\\h'`), ['/a b', '/c d', "/e'f", '/g\\h']);
});

test('a paste is files only when every word of it is one', (t) => {
  const folder = mkdtempSync(join(tmpdir(), 'axiboard-chat-files-'));
  t.after(() => rmSync(folder, { recursive: true, force: true }));
  const file = join(folder, 'a b.txt');
  writeFileSync(file, 'x');
  assert.deepEqual(droppedFiles(`'${file}' `), [file]);
  assert.equal(droppedFiles('  '), null);
  assert.equal(droppedFiles('hello there'), null);
  assert.equal(droppedFiles(join(folder, 'none')), null);
  assert.equal(droppedFiles(folder), null);
});

test('a picture pasted as bytes or as a data address', () => {
  const bytes = Buffer.from(png(2, 2), 'base64');
  assert.equal(pastedPicture(bytes)?.name, 'pasted-image.png');
  assert.equal(pastedPicture(Buffer.from(`data:image/png;base64,${png(2, 2)}`))?.bytes.length, bytes.length);
  assert.equal(pastedPicture(Buffer.from('GIF89a'))?.name, 'pasted-image.gif');
  assert.equal(pastedPicture(Buffer.from([0xff, 0xd8, 0xff, 0x00]))?.name, 'pasted-image.jpg');
  assert.equal(pastedPicture(Buffer.from('RIFF1234WEBP'))?.name, 'pasted-image.webp');
  assert.equal(pastedPicture(Buffer.from('data:image/png;base64,aGVsbG8=')), null);
  assert.equal(pastedPicture(Buffer.from('plain words')), null);
});

test('a file to attach is picked from the folders, or written', async () => {
  const link = createFakeLink({}, { computer: { 'list-project-file-names': [{ folder: '/w', files: ['src/a.ts'] }] } });
  const dialogs = fakeDialogs('/w/src/a.ts', 'notes.txt', null);
  assert.equal(await pickFile({ link, dialogs }, ['/w']), '/w/src/a.ts');
  assert.equal(await pickFile({ link, dialogs }, ['/w']), '/w/notes.txt');
  assert.equal(await pickFile({ link, dialogs }, []), null);
  const typed = dialogs.asked[0]?.asked['typed'];
  assert.ok(isTyped(typed));
  assert.equal(typed('a.ts'), null);
  assert.deepEqual(typed('./a'), { id: './a', title: 'Attach ./a', detail: 'the path as written' });
  // Folders that cannot be read leave a path to be written.
  const dark = fakeDialogs('/x');
  assert.equal(await pickFile({ link: createFakeLink(), dialogs: dark }, ['/w']), '/x');
  assert.deepEqual(dark.offered(), []);
});
