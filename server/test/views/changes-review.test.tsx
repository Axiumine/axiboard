// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A change to review: nothing is taken for a moment, single changes are chosen, and a text is saved with no answer.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { VIEWS } from '../../src/views/alerts/index';
import { createFakeLink } from '../support/fake-link';
import { answer, notice, pause, titleOfDialog, viewOf } from './screen';
import { renderView } from './support/screens';

const diff = { sessionId: 's1', diffId: 'd1', oldFilePath: '/w/a.ts', oldContent: 'one\ntwo\n', newContent: 'one\nthree\n', tabName: 'a.ts' };

/** The file of a change as the computer reads it now. */
const read = (content: string, version = 'v1') => ({ ok: true, previewType: 'text', content, version });

const engine = (waiting = diff) => createFakeLink({ 'list-pending-diffs': [waiting], 'mcp-diff-response': { ok: true }, 'mcp-diff-accept-edited': { ok: true } }, { computer: { 'read-file-for-panel': read(waiting.oldContent), 'save-file-for-panel': { ok: true, version: 'v2' } } });

async function open(waiting = diff) {
  const link = engine(waiting);
  const screen = await renderView(viewOf(VIEWS, 'alerts.changes'), {}, link, { width: 100, height: 30 });
  return { link, screen };
}

test('single changes are chosen here too, once the change has waited a moment', async () => {
  const { link, screen } = await open();
  await screen.press('c');
  assert.doesNotMatch(await screen.frame(), /to accept/);
  await pause(screen, 1100);
  await screen.press('c');
  assert.match(await screen.frame(), /Changes of a\.ts to accept/);
  await screen.press('escape');
  assert.doesNotMatch(await screen.frame(), /to accept/);
  assert.deepEqual(link.callsOf('mcp-diff-response'), []);
  await screen.destroy();
});

test('a text saved to the file answers nothing, and is what an accept sends after it', async () => {
  const { link, screen } = await open();
  await pause(screen, 1100);
  await screen.press('s', 'escape');
  assert.equal(link.callsOf('save-file-for-panel').length, 0);
  await screen.press('s');
  await screen.type('X');
  await screen.press('ctrl+s');
  const [path, text, options] = link.callsOf('save-file-for-panel')[0] ?? [];
  assert.equal(path, '/w/a.ts');
  assert.match(String(text), /X/);
  // Only over what was read: a change of the file meanwhile is not lost.
  assert.deepEqual(options, { expectedVersion: 'v1' });
  assert.equal(notice(screen), 'Saved!');
  assert.match(await screen.frame(), /Saved with your edits: a sends them\./);
  assert.deepEqual([link.callsOf('mcp-diff-response'), link.callsOf('mcp-diff-accept-edited')], [[], []]);
  // What was saved is what is expected there now: nothing is asked.
  link.answer('read-file-for-panel', read(String(text), 'v2'));
  await screen.press('s', 'ctrl+s');
  assert.equal(titleOfDialog(screen), undefined);
  assert.deepEqual(link.callsOf('save-file-for-panel')[1], ['/w/a.ts', text, { expectedVersion: 'v2' }]);
  await screen.press('a', 'return');
  assert.deepEqual(link.callsOf('mcp-diff-accept-edited'), [['s1', 'd1', text]]);
  await screen.destroy();
});

test('a save that did not happen says why, and changes nothing of what is proposed', async () => {
  const { link, screen } = await open();
  await pause(screen, 1100);
  link.answer('save-file-for-panel', { ok: false, error: 'File does not exist' });
  await screen.press('s', 'ctrl+s');
  assert.equal(notice(screen), 'File does not exist');
  link.answer('save-file-for-panel', null);
  await screen.press('s', 'ctrl+s');
  assert.equal(notice(screen), 'The file was not saved.');
  assert.doesNotMatch(await screen.frame(), /Saved with your edits/);
  await screen.destroy();
});

test('a file with CRLF lines keeps them, edited or not', async () => {
  const { link, screen } = await open({ ...diff, oldContent: 'one\r\ntwo\r\n', newContent: 'one\r\nthree\r\n' });
  await pause(screen, 1100);
  await screen.press('e', 'ctrl+s');
  assert.deepEqual(link.callsOf('mcp-diff-response'), [['s1', 'd1', 'accept']]);
  await screen.press('e');
  await screen.type('X');
  await screen.press('ctrl+s');
  assert.deepEqual(link.callsOf('mcp-diff-accept-edited'), [['s1', 'd1', 'one\r\nthree\r\nX']]);
  await screen.destroy();
});

test('a file of mixed line ends still holds what was saved to it, its own ends kept by the computer', async () => {
  const { link, screen } = await open({ ...diff, oldContent: 'one\r\ntwo\n', newContent: 'one\r\nthree\n' });
  await pause(screen, 1100);
  await screen.press('s', 'ctrl+s');
  assert.equal(notice(screen), 'Saved!');
  const [, text] = link.callsOf('save-file-for-panel')[0] ?? [];
  assert.equal(text, 'one\r\nthree\n');
  link.answer('read-file-for-panel', read('one\nthree\r\n', 'v2'));
  await screen.press('s', 'ctrl+s');
  assert.equal(titleOfDialog(screen), undefined);
  // Opened and left as it was, its line ends are no edit.
  await screen.press('e', 'ctrl+s');
  assert.deepEqual(link.callsOf('mcp-diff-response'), [['s1', 'd1', 'accept']]);
  await screen.destroy();
});

test('a change answered elsewhere while its text is written is not saved to the file', async () => {
  const { link, screen } = await open();
  await pause(screen, 1100);
  await screen.press('s');
  link.answer('list-pending-diffs', []);
  await screen.press('ctrl+s');
  assert.deepEqual(link.callsOf('save-file-for-panel'), []);
  assert.equal(notice(screen), 'Someone answered this change first.');
  assert.match(await screen.frame(), /No change waits/);
  await screen.destroy();
});

test('a file changed since the change was proposed is not written over without asking', async () => {
  const { link, screen } = await open();
  link.answer('read-file-for-panel', read('one\ntwo\nNEWER\n', 'v9'));
  await pause(screen, 1100);
  await screen.press('s');
  assert.match(await screen.frame(), /ctrl\+s saves · esc cancels/);
  await screen.press('ctrl+s');
  assert.equal(titleOfDialog(screen), 'The file changed on the computer');
  assert.deepEqual(link.callsOf('save-file-for-panel'), []);
  // Keep editing: the text is there to write again.
  await answer(screen, 'keep');
  assert.equal(titleOfDialog(screen), 'Save to the file, without answering');
  await screen.press('ctrl+s');
  await answer(screen, null);
  await screen.press('ctrl+s');
  await answer(screen, 'leave');
  assert.equal(titleOfDialog(screen), undefined);
  assert.deepEqual(link.callsOf('save-file-for-panel'), []);
  await screen.press('s', 'ctrl+s');
  await answer(screen, 'overwrite');
  assert.deepEqual(link.callsOf('save-file-for-panel'), [['/w/a.ts', 'one\nthree\n', { expectedVersion: 'v9' }]]);
  assert.equal(notice(screen), 'Saved!');
  await screen.destroy();
});

test('a file that changes as it is saved is asked about, and a change answered by then is not saved', async () => {
  const { link, screen } = await open();
  link.answer('save-file-for-panel', (_path: unknown, _text: unknown, options: unknown) => (JSON.stringify(options) === '{"expectedVersion":"v1"}' ? { ok: false, code: 'CHANGED', error: 'The file changed on the computer', version: 'v7' } : { ok: true, version: 'v8' }));
  await pause(screen, 1100);
  await screen.press('s', 'ctrl+s');
  assert.equal(titleOfDialog(screen), 'The file changed on the computer');
  await answer(screen, 'overwrite');
  assert.deepEqual(link.callsOf('save-file-for-panel')[1]?.[2], { expectedVersion: 'v7' });
  await screen.press('s', 'ctrl+s');
  link.answer('list-pending-diffs', []);
  await answer(screen, 'overwrite');
  assert.equal(notice(screen), 'Someone answered this change first.');
  assert.equal(link.callsOf('save-file-for-panel').length, 2);
  await screen.destroy();
});

test('a file that is not there is not written', async () => {
  const { link, screen } = await open();
  await pause(screen, 1100);
  link.answer('read-file-for-panel', { ok: false, code: 'ENOENT', error: 'no such file' });
  await screen.press('s', 'ctrl+s');
  assert.equal(notice(screen), 'The file is not there: accept the change to make it.');
  assert.deepEqual(link.callsOf('save-file-for-panel'), []);
  await screen.destroy();
});

test('a file that cannot be compared, too large or read as a picture, is written only on a yes', async () => {
  const { link, screen } = await open();
  await pause(screen, 1100);
  link.answer('read-file-for-panel', { ok: false, code: 'PREVIEW_UNAVAILABLE', error: 'File is too large to preview' });
  await screen.press('s', 'ctrl+s');
  assert.equal(titleOfDialog(screen), 'Whether the file changed cannot be told here');
  await answer(screen, 'leave');
  assert.deepEqual(link.callsOf('save-file-for-panel'), []);
  // As the computer reads an .svg.
  link.answer('read-file-for-panel', { ok: true, previewType: 'image', base64: 'PHN2Zy8+', version: 'v1' });
  const overwrite = async (): Promise<void> => {
    await screen.press('s', 'ctrl+s');
    await answer(screen, 'overwrite');
  };
  link.answer('save-file-for-panel', { ok: false, error: 'No space' });
  await overwrite();
  assert.equal(notice(screen), 'No space');
  link.answer('save-file-for-panel', null);
  await overwrite();
  assert.equal(notice(screen), 'Could not save the file.');
  link.answer('save-file-for-panel', { ok: true });
  await overwrite();
  assert.equal(notice(screen), 'Saved!');
  assert.deepEqual(link.callsOf('save-file-for-panel').at(-1), ['/w/a.ts', 'one\nthree\n']);
  await screen.destroy();
});

test('a change that cannot be shown to its end takes no accept, whole or by its changes', async () => {
  const added = { ...diff, oldContent: '', newContent: 'line\n'.repeat(6000) };
  const apart = (word: string) => Array.from({ length: 2000 }, (_, index) => `${word}${index}`).join('\n');
  const far = { ...diff, oldContent: apart('a'), newContent: apart('b') };
  for (const waiting of [added, far]) {
    const { link, screen } = await open(waiting);
    await pause(screen, 1100);
    const refused = 'That yes is not taken: the change is too large to be shown whole. Press e to read the proposed file and accept it.';
    await screen.press('a');
    assert.equal(notice(screen), refused);
    // The next key takes the notice away, and the Enter of a yes finds nothing prepared.
    await screen.press('return', 'c');
    assert.equal(notice(screen), refused);
    assert.doesNotMatch(await screen.frame(), /to accept/);
    assert.deepEqual([link.callsOf('mcp-diff-response'), link.callsOf('mcp-diff-accept-edited')], [[], []]);
    await screen.destroy();
  }
});
