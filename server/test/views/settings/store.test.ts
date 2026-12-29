// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fieldsFor } from '@axiboard/shared/settings-fields';
import { createSave, noted, readSettings, reasonOf, saveGlobal } from '../../../src/views/settings/store';
import { fakeLink, infoWith } from './fixtures';

const chrome =
  fieldsFor('agents')
    .flatMap((section) => section.fields)
    .find((field) => field.key === 'chrome') ?? assert.fail('chrome');

test('why something failed', async () => {
  assert.equal(reasonOf(new Error('No.')), 'No.');
  assert.equal(reasonOf('No.'), 'Not saved');
  assert.deepEqual(await noted(async () => {}), { saved: true });
  assert.deepEqual(await noted(() => Promise.reject(new Error('No.'))), { error: 'No.' });
});

test('the settings come with the models of Codex, and without them when there are none to read', async () => {
  const read = async (answers: Parameters<typeof fakeLink>[0]) => (await readSettings(fakeLink({ 'get-global-settings': () => infoWith({ disabledHarnesses: ['claude'] }), ...answers }).link)).clis;
  const listed = await read({ 'get-codex-models': () => [{ slug: 'gpt-a', visible: true }] });
  assert.deepEqual(
    listed.map(({ cli, on }) => [cli, on]),
    [
      ['claude', false],
      ['codex', true],
    ],
  );
  assert.equal(listed[1]?.models?.length, 1);
  assert.equal((await read({}))[1]?.models?.length, 0);
  assert.equal((await read({ 'get-codex-models': () => ({ error: 'x' }) }))[1]?.models?.length, 0);
  assert.equal((await read({ 'get-codex-models': () => Promise.reject(new Error('x')) }))[1]?.models?.length, 0);
});

test('a patch the engine refuses throws its reason', async () => {
  const save = (answer: unknown) => saveGlobal(fakeLink({ 'set-global-settings': () => answer }).link, { chrome: true });
  assert.deepEqual(await save({ ok: true, settings: {} }), { ok: true, settings: {} });
  await assert.rejects(save({ ok: false, error: 'No.' }), /No\./);
  await assert.rejects(save({ ok: false }), /Not saved/);
});

test('saves go one after the other, each against what is in force by then', async () => {
  let on = false;
  const { link, asked } = fakeLink({
    'get-global-settings': () => infoWith({ chrome: on }),
    'set-global-settings': (patch) => {
      on = (patch as { chrome: boolean }).chrome;
      return { ok: true, settings: patch };
    },
  });
  const save = createSave(link);
  const results = await Promise.all([save(chrome, true), save(chrome, false)]);
  assert.deepEqual(
    results.map(({ saved }) => saved),
    [true, true],
  );
  assert.deepEqual(
    asked.map(([method]) => method),
    ['get-global-settings', 'set-global-settings', 'get-global-settings', 'set-global-settings'],
  );
});

test('a save whose settings cannot be read says why, and the next one still goes', async () => {
  const save = createSave(fakeLink({}).link);
  assert.deepEqual(await save(chrome, true), { saved: false, error: 'No get-global-settings' });
  assert.equal((await save(chrome, true)).saved, false);
});
