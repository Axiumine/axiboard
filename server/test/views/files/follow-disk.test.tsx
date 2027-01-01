// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A file on screen follows what is written to it; with edits here, which stays is asked.
import { getTreeSitterClient } from '@opentui/core';
import assert from 'node:assert/strict';
import { after, test } from 'node:test';
import type { ViewTarget } from '../../../src/ui/contract';
import { unsavedOf } from '../../../src/ui/unsaved';
import { VIEWS } from '../../../src/views/files/index';
import { createFakeLink, type FakeLink } from '../../support/fake-link';
import { png } from '../../support/png';
import { V1, V2, V9 } from '../fixtures';
import { answer, notice, titleOfDialog, viewOf } from '../screen';
import { renderView } from '../support/screens';

after(() => getTreeSitterClient().destroy());

const target: ViewTarget = { projectId: 'p1', folder: '/w', focusOn: { path: 'notes.txt' } };
const text = (content: string, version = V1) => ({ ok: true, previewType: 'text', content, version });
const engine = (content: string) => createFakeLink({ 'read-project-file': text(content), 'save-project-file': { ok: true, version: V9 } }, { computer: { 'watch-file': { ok: true }, 'unwatch-file': { ok: true } } });

async function open(link: FakeLink) {
  const screen = await renderView(viewOf(VIEWS, 'files.editor'), target, link, { width: 120 });
  const written = (answered: unknown) => {
    link.answer('read-project-file', answered);
    return screen.run(() => link.emit('file-changed', '/w/notes.txt'));
  };
  return { ...screen, written };
}

test('a file written to is taken in place, the cursor where it was', async () => {
  const link = engine('one\ntwo\n');
  const screen = await open(link);
  assert.deepEqual(link.callsOf('watch-file'), [['/w/notes.txt']]);
  await screen.press('down');
  await screen.written(text('zero\nsecond\nthree\n', V2));
  assert.match(await screen.frame(), /zero[\s\S]*second[\s\S]*three/);
  assert.doesNotMatch(await screen.frame(), /Not saved|Changed on disk/);
  await screen.type('X');
  assert.match(await screen.frame(), /Xsecond/);
  const reads = link.callsOf('read-project-file').length;
  await screen.run(() => link.emit('file-changed', '/w/other.txt'));
  await screen.run(() => link.emit('projects-changed'));
  assert.equal(link.callsOf('read-project-file').length, reads);
  await screen.destroy();
  assert.deepEqual(link.callsOf('unwatch-file'), [['/w/notes.txt']]);
});

test('with edits, the text stays until the user says which to keep', async () => {
  const link = engine('old\n');
  const screen = await open(link);
  await screen.type('X');
  await screen.written(text('theirs\n', V2));
  assert.match(await screen.frame(), /Changed on disk[\s\S]*Xold/);
  await screen.press('ctrl+l');
  assert.equal(titleOfDialog(screen), 'This file changed on disk');
  await answer(screen, null);
  assert.match(await screen.frame(), /Changed on disk/);
  await screen.press('ctrl+l');
  await answer(screen, 'compare');
  assert.match(await screen.frame(), /-theirs[\s\S]*\+Xold|theirs[\s\S]*Xold/);
  // Escape closes the find of the comparison first, then the comparison.
  await screen.press('/', 'escape');
  await screen.press('escape');
  assert.match(await screen.frame(), /Changed on disk[\s\S]*Xold/);
  await screen.press('ctrl+l');
  await answer(screen, 'keep');
  assert.doesNotMatch(await screen.frame(), /Changed on disk/);
  await screen.press('ctrl+s');
  assert.deepEqual(link.callsOf('save-project-file'), [['/w', 'notes.txt', 'Xold\n', V2]]);
  await screen.type('Y');
  await screen.written(text('newer\n', V9));
  await screen.press('ctrl+l');
  await answer(screen, 'reload');
  assert.match(await screen.frame(), /newer/);
  assert.deepEqual(unsavedOf(screen.hosts.unsaved), []);
  await screen.destroy();
});

test('what is on disk as here, or as it was read, is no change to ask about', async () => {
  const link = engine('old\n');
  const screen = await open(link);
  await screen.type('X');
  await screen.written(text('other\n', V2));
  await screen.written(text('old\n', V1));
  assert.doesNotMatch(await screen.frame(), /Changed on disk/);
  assert.match(await screen.frame(), /Xold/);
  await screen.written(text('Xold\n', V9));
  assert.doesNotMatch(await screen.frame(), /Changed on disk|Not saved/);
  await screen.destroy();
});

test('one that is gone, or is no text any more, leaves what is on screen', async () => {
  const link = engine('kept\n');
  const screen = await open(link);
  await screen.written({ ok: false, code: 'ENOENT' });
  link.answer('list-project-directory', { ok: true });
  await screen.written({ ok: true, previewType: 'image' });
  assert.match(await screen.frame(), /kept/);
  assert.equal(notice(screen), undefined);
  await screen.destroy();
});

test('a file with CRLF lines is compared line by line, and the comparison alone has a find', async () => {
  const screen = await open(engine('one\r\ntwo\r\nthree\r\n'));
  await screen.type('X');
  await screen.written(text('one\r\nTWO\r\nthree\r\n', V2));
  await screen.press('ctrl+l');
  await answer(screen, 'compare');
  // A line that is the same in both is drawn once.
  assert.equal((await screen.frame()).match(/three/g)?.length, 1);
  await screen.press('ctrl+f');
  assert.doesNotMatch(await screen.frame(), /\bAa\b/);
  await screen.press('escape');
  await screen.press('escape');
  assert.doesNotMatch(await screen.frame(), /\bAa\b/);
  await screen.destroy();
});

test('versions too far apart are not drawn side by side', async () => {
  const lines = (word: string) => Array.from({ length: 2000 }, (_, index) => `${word}${index}`).join('\n');
  const screen = await open(engine(lines('a')));
  await screen.type('X');
  await screen.written(text(lines('b'), V2));
  await screen.press('ctrl+l');
  await answer(screen, 'compare');
  assert.match(await screen.frame(), /Too many changes to show here\./);
  await screen.destroy();
});

test('one closed while it is read is left alone', async () => {
  for (const ask of ['reload', 'written'] as const) {
    const link = engine('kept\n');
    const screen = await open(link);
    const slow = Promise.withResolvers<unknown>();
    if (ask === 'written') await screen.written(() => slow.promise);
    else {
      link.answer('read-project-file', () => slow.promise);
      await screen.press('ctrl+l');
    }
    await screen.destroy();
    slow.resolve(text('late\n', V2));
    await new Promise((resolve) => setImmediate(resolve));
    assert.deepEqual(link.callsOf('save-project-file'), []);
  }
});

test('a picture written again is drawn again, and a file that cannot be read closes by escape', async () => {
  const link = createFakeLink({ 'read-project-file': { ok: true, previewType: 'image', base64: png(4, 4) } });
  const screen = await open(link);
  assert.match(await screen.frame(), /4 × 4/);
  await screen.written({ ok: true, previewType: 'image', base64: png(8, 8) });
  assert.match(await screen.frame(), /8 × 8/);
  await screen.destroy();
  const gone = await open(createFakeLink({ 'read-project-file': { ok: false, code: 'ENOENT' } }));
  assert.ok(gone.hints().some((hint) => hint.label === 'close'));
  await gone.press('escape');
  await gone.destroy();
});
