// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { aboutRows, licenceChoices, licenceText } from '../../../src/views/settings/about';
import { findSettings, rowsOfTab, whereOf } from '../../../src/views/settings/search';
import { readUpdate, readVersion, runUpdate, updateRows } from '../../../src/views/settings/update';
import { fakeDialogs, fakeLink, infoWith } from './fixtures';

const available = { state: { mode: 'auto', phase: 'available', version: '2.0.0' }, version: '1.0.0' } as const;

test('the update is read with the version in use, and not at all from an engine without it', async () => {
  const { link } = fakeLink({ 'updater-state': () => available.state, 'get-app-version': () => '1.0.0' });
  assert.deepEqual(await readUpdate(link), available);
  assert.equal(await readUpdate(fakeLink({}).link), null);
  assert.equal(await readVersion(fakeLink({ 'get-app-version': () => 7 }).link), null);
});

test('the rows of an update: the version, what can be pressed, the pages', () => {
  assert.deepEqual(
    updateRows(available).map((row) => [row.title, row.kind, row.action]),
    [
      ['Version', 'info', undefined],
      ['Download', 'action', 'download'],
      ['Release notes', 'info', undefined],
    ],
  );
  const manual = updateRows({ state: { mode: 'manual', phase: 'current' }, version: null });
  assert.match(manual[0]?.help ?? '', /download page/);
});

test('an action is sent to the engine; a restart asks first', async () => {
  const { link, asked } = fakeLink({ 'updater-check': () => null, 'updater-download': () => null, 'updater-install': () => null });
  const no = fakeDialogs(false);
  const yes = fakeDialogs(true);
  assert.deepEqual(await runUpdate('check', link, no.dialogs), { saved: true });
  assert.deepEqual(await runUpdate('download', link, no.dialogs), { saved: true });
  assert.equal(await runUpdate('install', link, no.dialogs), null);
  assert.deepEqual(await runUpdate('install', link, yes.dialogs), { saved: true });
  assert.equal(yes.shown[0]?.title, 'Restart to update?');
  assert.deepEqual(asked, [['updater-check'], ['updater-download'], ['updater-install', true]]);
});

test('About has the version, the source code and the licences', async () => {
  assert.deepEqual(
    aboutRows('1.0.0').map((row) => row.value),
    ['version 1.0.0', 'github.com/Axiumine/axiboard', ''],
  );
  assert.equal(aboutRows(null)[0]?.value, 'unknown');
  const documents = [
    { id: 'product', title: 'Axiboard', kind: 'text', available: true },
    { id: 'gh', title: 'GitHub CLI', kind: 'text', available: false },
    { id: 'chromium', title: 'Chromium', kind: 'page', available: true },
  ] as const;
  assert.deepEqual(licenceChoices(documents), [
    { id: 'product', title: 'Axiboard', disabled: false },
    { id: 'gh', title: 'GitHub CLI', disabled: true },
  ]);
  const read = async (id: string) => (id === 'product' ? { text: 'GPL' } : { error: 'Not there.' });
  const licences = { list: async () => documents, read };
  assert.equal(await licenceText(licences, 'product'), 'GPL');
  assert.equal(await licenceText(licences, 'gh'), 'Not there.');
});

test('each tab has its rows, only as far as they are read', () => {
  assert.deepEqual(rowsOfTab('agents', {}), []);
  assert.equal(rowsOfTab('about', {}).length, 3);
  const application = rowsOfTab('application', { info: infoWith(), update: available });
  assert.ok(application.some(({ id }) => id === 'appTheme') && application.some(({ id }) => id === 'update-download'));
  assert.ok(!rowsOfTab('notifications', { info: infoWith(), update: available }).some(({ section }) => section === 'Updates'));
});

test('the search looks through every tab, titles first, and says where each one is', () => {
  const sources = { info: infoWith(), update: null, version: '1.0.0' };
  const found = findSettings(sources, 'theme');
  assert.equal(found.groups[0]?.label, 'Found in titles');
  assert.equal(found.groups[0]?.rows[0]?.id, 'appTheme');
  assert.equal(whereOf(found.groups[0]?.rows[0] ?? assert.fail()), 'Application');
  assert.match(found.status, /found$/);
  assert.deepEqual(findSettings(sources, '').groups, []);
  assert.equal(findSettings(sources, 'zzzz').status, 'No setting matches “zzzz”.');
  assert.equal(whereOf({ ...aboutRows(null)[0]!, tab: 'gone' as 'about' }), 'About');
});
