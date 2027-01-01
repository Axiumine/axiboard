// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A change to review: nothing is taken for a moment, single changes are chosen, and a text is saved with no answer.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { VIEWS } from '../../src/views/alerts/index';
import { createFakeLink } from '../support/fake-link';
import { notice, pause, viewOf } from './screen';
import { renderView } from './support/screens';

const diff = { sessionId: 's1', diffId: 'd1', oldFilePath: '/w/a.ts', oldContent: 'one\ntwo\n', newContent: 'one\nthree\n', tabName: 'a.ts' };

const engine = (waiting = diff) => createFakeLink({ 'list-pending-diffs': [waiting], 'mcp-diff-response': { ok: true }, 'mcp-diff-accept-edited': { ok: true } }, { computer: { 'save-file-for-panel': { ok: true } } });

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
  const [path, text] = link.callsOf('save-file-for-panel')[0] ?? [];
  assert.equal(path, '/w/a.ts');
  assert.match(String(text), /X/);
  assert.equal(notice(screen), 'Saved!');
  assert.match(await screen.frame(), /Saved with your edits: a sends them\./);
  assert.deepEqual([link.callsOf('mcp-diff-response'), link.callsOf('mcp-diff-accept-edited')], [[], []]);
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
  assert.equal(notice(screen), 'Could not save the file.');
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
