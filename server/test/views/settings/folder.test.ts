// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { following, editFolderRow, folderKey, folderRows, readFolder, toggleInherit } from '../../../src/views/settings/folder';
import { createFakeLink } from '../../support/fake-link';
import { answering, infoWith } from './fixtures';

/** A folder with `own` settings; the dialogs answer `replies`. */
function folder(own: Record<string, unknown>, replies: (string | null)[] = [], answer: unknown = { ok: true, settings: {} }) {
  const data = { own, info: infoWith() };
  const link = createFakeLink({ 'set-folder-settings': answer });
  const { dialogs, shown, notices } = answering(...replies);
  const row = (id: string) => folderRows(data).find((one) => one.id === id) ?? assert.fail(id);
  return { context: { link, dialogs, path: '/work', data }, row, sent: () => link.callsOf('set-folder-settings'), shown, notices };
}

test('the settings of a folder are read by its key, none when it has none', async () => {
  const link = createFakeLink({ 'get-folder-settings': null, 'get-global-settings': infoWith() });
  assert.deepEqual((await readFolder(link, '/work')).own, {});
  assert.deepEqual(link.callsOf('get-folder-settings'), [[folderKey('/work')]]);
  const own = createFakeLink({ 'get-folder-settings': { chrome: true }, 'get-global-settings': infoWith() });
  assert.deepEqual((await readFolder(own, '/work')).own, { chrome: true });
});

test('each row follows the global setting until the folder has its own', () => {
  const { row } = folder({ chrome: true });
  assert.deepEqual([row('chrome').value, row('chrome').inherits], ['On', false]);
  assert.deepEqual([row('worktree').value, row('worktree').inherits], ['Off', true]);
});

test('an inherited row is not edited; Use global default turns it into its own, and back', async () => {
  const inherited = folder({});
  assert.equal(await editFolderRow(inherited.row('chrome'), inherited.context), null);
  assert.deepEqual(inherited.notices, [following('chrome').why]);
  assert.equal(await editFolderRow(inherited.row('permissionMode'), inherited.context), null);
  assert.equal(inherited.notices.at(-1), 'Follows your last choice: turn off “Use my last choice” to change it.');
  assert.deepEqual(await toggleInherit(inherited.row('chrome'), inherited.context), { saved: true });
  assert.deepEqual(inherited.sent(), [['project:/work', { chrome: false }]]);
  const own = folder({ chrome: true });
  await toggleInherit(own.row('chrome'), own.context);
  assert.deepEqual(own.sent(), [['project:/work', { chrome: null }]]);
});

test('a switch turns, a choice is picked without the empty one, a text is trimmed', async () => {
  const bool = folder({ chrome: true });
  await editFolderRow(bool.row('chrome'), bool.context);
  assert.deepEqual(bool.sent(), [['project:/work', { chrome: false }]]);
  const choice = folder({ permissionMode: 'plan' }, ['auto']);
  await editFolderRow(choice.row('permissionMode'), choice.context);
  assert.ok(!choice.shown[0]?.choices?.some(({ id }) => id === ''));
  assert.deepEqual(choice.sent(), [['project:/work', { permissionMode: 'auto' }]]);
  const text = folder({ worktreeName: 'a' }, [' b ']);
  await editFolderRow(text.row('worktreeName'), text.context);
  assert.deepEqual(text.sent(), [['project:/work', { worktreeName: 'b' }]]);
});

test('nothing is saved for a choice or a text left as it is', async () => {
  for (const reply of ['plan', null]) {
    const same = folder({ permissionMode: 'plan' }, [reply]);
    assert.equal(await editFolderRow(same.row('permissionMode'), same.context), null);
  }
  for (const reply of ['a', null]) {
    const same = folder({ worktreeName: 'a' }, [reply]);
    assert.equal(await editFolderRow(same.row('worktreeName'), same.context), null);
    assert.equal(same.sent().length, 0);
  }
});

test('a refusal of the engine is the note', async () => {
  const refused = folder({ chrome: true }, [], { ok: false, error: 'No.' });
  assert.deepEqual(await editFolderRow(refused.row('chrome'), refused.context), { error: 'No.' });
  const mute = folder({ chrome: true }, [], { ok: false });
  assert.deepEqual(await toggleInherit(mute.row('chrome'), mute.context), { error: 'Not saved' });
});
