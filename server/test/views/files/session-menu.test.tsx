// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The menu of a row of a session's file browser, with the desktop's words.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { VIEWS } from '../../../src/views/files/index';
import { createFakeLink } from '../../support/fake-link';
import { answer, pause, titleOfDialog, viewOf } from '../screen';
import { renderView } from '../support/screens';

const view = viewOf(VIEWS, 'files.session');
const entry = (relativePath: string, type = 'file', viewable = true) => ({ name: relativePath.split('/').pop(), relativePath, type, size: 5, viewable, previewType: 'text' });

const engine = (entries: unknown[]) =>
  createFakeLink({ 'launch-session': { sessionId: 'new1' }, 'get-session-states': [{ sessionId: 'new1' }], 'terminal-input': { ok: true } }, { computer: { 'list-project-directory': (_root: string, folder: string) => ({ ok: true, entries: folder ? [] : entries }), 'manage-project-entry': { ok: true } } });

test('a file of a session opens, says who changed it, is copied, renamed, and opened with a program', async (context) => {
  const previous = process.env['EDITOR'];
  process.env['EDITOR'] = 'vim';
  context.after(() => {
    if (previous === undefined) delete process.env['EDITOR'];
    else process.env['EDITOR'] = previous;
  });
  const link = engine([entry('sub', 'directory'), entry('a.md'), entry('b.bin', 'file', false)]);
  const screen = await renderView(view, { sessionId: 's', folder: '/w' }, link, { width: 100, height: 40 });
  const choose = async (downs: number, choice: string): Promise<void> => {
    await screen.press('home', ...Array.from({ length: downs }, () => 'down'), '.');
    await answer(screen, choice);
  };
  await choose(1, 'open');
  assert.deepEqual(screen.place(), { viewId: 'files.session-file', target: { sessionId: 's', folder: '/w', focusOn: { filePath: '/w/a.md', panel: '1' } } });
  await choose(1, 'who');
  assert.equal(screen.place().viewId, 'agents.who');
  await choose(1, 'copy');
  await choose(1, 'copy-relative');
  await choose(1, 'rename');
  await answer(screen, 'z.md');
  await choose(1, 'open-with');
  await answer(screen, 'editor');
  assert.equal(screen.place().viewId, 'files.session-file');
  await choose(1, 'open-with');
  await answer(screen, 'run:vim');
  await answer(screen, true);
  await pause(screen, 200);
  assert.deepEqual(link.callsOf('terminal-input'), [
    ['new1', 'vim /w/a.md'],
    ['new1', '\r'],
  ]);
  await screen.rightClick('b.bin');
  assert.equal(titleOfDialog(screen), 'b.bin');
  // Of the row clicked, not of the one the cursor was on.
  await answer(screen, 'trash');
  assert.equal(titleOfDialog(screen), 'Move “b.bin” to the Trash?');
  await answer(screen, false);
  await choose(0, 'open');
  await choose(0, 'trash');
  assert.equal(titleOfDialog(screen), 'Move “sub” to the Trash?');
  await answer(screen, false);
});

test('an empty folder has no menu and nothing to change', async () => {
  const screen = await renderView(view, { sessionId: 's', folder: '/w' }, engine([]), { width: 100 });
  await screen.press('.', 'r', 'delete');
  assert.equal(titleOfDialog(screen), undefined);
});
