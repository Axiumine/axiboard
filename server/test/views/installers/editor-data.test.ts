// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { inputOf, saveInstaller } from '../../../src/views/installers/editor-data';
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
