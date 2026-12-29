// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The stand-in's dialogs: nobody answers, so a question gets its cancel button.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { choosing, dialog, onDialog } from '../../src/electron/dialog.ts';

const trust = { message: 'Trust these folders?', buttons: ['Trust and Start', 'Start Without Trusting'], cancelId: 1 };

test('a question nobody hears is answered with its cancel button, never the first', async () => {
  assert.equal(dialog.showMessageBoxSync(trust), 1);
  const heard = [];
  onDialog((text) => heard.push(text));
  assert.deepEqual(await dialog.showMessageBox({}, trust), { response: 1, checkboxChecked: false });
  assert.match(heard[0], /"Trust these folders\?" answered with "Start Without Trusting"/);
  assert.equal(dialog.showMessageBoxSync({ buttons: ['Save', 'Lose', 'Cancel'] }), 2);
  assert.equal(dialog.showMessageBoxSync({ message: 'Done', buttons: ['OK'] }), 1);
  assert.equal(dialog.showMessageBoxSync(), 1);
  assert.match(heard.at(-1), /answered with "cancel"/);
  dialog.showErrorBox('Could not start', 'Why');
  assert.equal(heard.at(-1), 'Could not start\n\nWhy');
});

test('a dialog for a file is cancelled, unless the call brought the file', async () => {
  assert.deepEqual(await dialog.showOpenDialog(), { canceled: true, filePaths: [] });
  assert.deepEqual(await dialog.showSaveDialog(), { canceled: true, filePath: '' });
  assert.deepEqual(await choosing('/in.json', () => dialog.showOpenDialog()), { canceled: false, filePaths: ['/in.json'] });
  assert.deepEqual(await choosing('/out.json', () => dialog.showSaveDialog()), { canceled: false, filePath: '/out.json' });
  // Only the first dialog, and only while the call starts.
  const both = choosing('/one', () => [dialog.showOpenDialog(), dialog.showOpenDialog()]);
  assert.deepEqual(
    (await Promise.all(both)).map((answer) => answer.canceled),
    [false, true],
  );
  assert.throws(() => choosing('/lost', () => assert.fail('no dialog')), /no dialog/);
  assert.equal((await dialog.showOpenDialog()).canceled, true);
});
