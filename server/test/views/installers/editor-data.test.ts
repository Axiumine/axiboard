// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import assert from 'node:assert/strict';
import { homedir } from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { exportInstallers, filePathOf, importInstallers, inputOf, saveInstaller } from '../../../src/views/installers/editor-data';
import { createFakeLink } from '../../support/fake-link';

const fields = { url: 'https://example.org/a', description: 'Does.', category: 'Tools' };

test('the fields of a form, as the computer takes them', () => {
  assert.deepEqual(inputOf({ ...fields, extra: true }), fields);
});

test('an entry is saved by the computer, or says why not', async () => {
  for (const answer of [{ ok: true, id: 'a' }, null, 'done']) {
    const link = createFakeLink({}, { computer: { 'save-installer': answer } });
    await saveInstaller(link, null, fields);
    assert.deepEqual(link.callsOf('save-installer'), [[null, fields]]);
  }
  const refused = createFakeLink({}, { computer: { 'save-installer': { ok: false, error: 'Write a description.' } } });
  await assert.rejects(saveInstaller(refused, 'a', fields), { message: 'Write a description.' });
});

test('a path as it is written, with the home folder for ~/', () => {
  assert.equal(filePathOf(' /tmp/a.json '), '/tmp/a.json');
  assert.equal(filePathOf('~/a.json'), path.join(homedir(), 'a.json'));
});

test('an export and an import say what came of them', async () => {
  const link = createFakeLink({}, { computer: { 'export-installers': { ok: true, count: 2 }, 'import-installers': { ok: true, added: 0, duplicates: 0, invalid: 3 } } });
  assert.equal(await exportInstallers(link, '/tmp/a.json'), '2 exported.');
  assert.equal(await importInstallers(link, '/tmp/a.json'), '0 added, 3 not valid.');
  link.answer('export-installers', { canceled: true });
  link.answer('import-installers', { canceled: true });
  assert.equal(await exportInstallers(link, '/tmp/a.json'), '');
  assert.equal(await importInstallers(link, '/tmp/a.json'), '');
  link.answer('import-installers', { ok: false, error: 'This file is not a list of installers.' });
  await assert.rejects(importInstallers(link, '/tmp/a.json'), { message: 'This file is not a list of installers.' });
});
