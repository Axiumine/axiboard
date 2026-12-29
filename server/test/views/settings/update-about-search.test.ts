// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { aboutRows, licenceChoices, licenceDocuments, licenceText } from '../../../src/views/settings/about';
import { findSettings, rowsOfTab, whereOf } from '../../../src/views/settings/search';
import { readUpdate, readVersion, runUpdate, updateRows } from '../../../src/views/settings/update';
import { createFakeLink } from '../../support/fake-link';
import { answering, infoWith } from './fixtures';

const available = { state: { mode: 'auto', phase: 'available', version: '2.0.0' }, version: '1.0.0' } as const;

test('the update is read with the version in use, and not at all from an engine without it', async () => {
  const link = createFakeLink({ 'updater-state': available.state, 'get-app-version': '1.0.0' });
  assert.deepEqual(await readUpdate(link), available);
  assert.equal(await readUpdate(createFakeLink({}, { missing: ['updater-state'] })), null);
  assert.equal(await readVersion(createFakeLink({ 'get-app-version': 7 })), null);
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
  const link = createFakeLink({ 'updater-check': null, 'updater-download': null, 'updater-install': null });
  const no = answering(false);
  const yes = answering(true);
  assert.deepEqual(await runUpdate('check', link, no.dialogs), { saved: true });
  assert.deepEqual(await runUpdate('download', link, no.dialogs), { saved: true });
  assert.equal(await runUpdate('install', link, no.dialogs), null);
  assert.deepEqual(await runUpdate('install', link, yes.dialogs), { saved: true });
  assert.equal(yes.shown[0]?.title, 'Restart to update?');
  assert.deepEqual(
    link.calls.map(({ method, params }) => [method, ...params]),
    [['updater-check'], ['updater-download'], ['updater-install', true]],
  );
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
  const read = (id: string) => Promise.resolve(id === 'product' ? { text: 'GPL' } : { error: 'Not there.' });
  const licences = { list: () => Promise.resolve(documents), read };
  assert.equal(await licenceText(licences, 'product'), 'GPL');
  assert.equal(await licenceText(licences, 'gh'), 'Not there.');
});

test('what the engine says of the licences is taken only in its own shape', async () => {
  const good = { id: 'product', title: 'Axiboard', kind: 'text', available: true };
  const link = createFakeLink({}, { computer: { 'license-documents-list': [good, null, { id: 'x' }, { ...good, kind: 'film' }], 'license-documents-read': { error: 'Not there.' } } });
  const documents = licenceDocuments(link);
  assert.deepEqual(await documents.list(), [good]);
  assert.deepEqual(await documents.read('product'), { error: 'Not there.' });
  link.answer('license-documents-read', { text: 'GPL' });
  assert.deepEqual(await documents.read('product'), { text: 'GPL' });
  link.answer('license-documents-read', null);
  assert.deepEqual(await documents.read('product'), { error: 'This document cannot be read.' });
  link.answer('license-documents-list', null);
  assert.deepEqual(await documents.list(), []);
});

test('each tab has its rows, only as far as they are read', () => {
  assert.deepEqual(rowsOfTab('agents', {}), []);
  assert.deepEqual(
    rowsOfTab('application', {}).map(({ opens }) => opens),
    ['installers.list', 'database.upkeep', 'knowledge.program', 'prompt-improver.settings'],
  );
  assert.equal(rowsOfTab('about', {}).length, 3);
  const application = rowsOfTab('application', { info: infoWith(), update: available });
  assert.ok(application.some(({ id }) => id === 'appTheme') && application.some(({ id }) => id === 'update-download'));
  assert.ok(!rowsOfTab('notifications', { info: infoWith(), update: available }).some(({ section }) => section === 'Updates'));
});

test('the search looks through every tab, titles first, and says where each one is', () => {
  const sources = { info: infoWith(), update: null, version: '1.0.0' };
  const found = findSettings(sources, 'theme');
  const [titles] = found.groups;
  assert.equal(titles?.label, 'Found in titles');
  const [best] = titles.rows;
  assert.equal(best?.id, 'appTheme');
  assert.equal(whereOf(best), 'Application');
  assert.match(found.status, /found$/);
  assert.deepEqual(findSettings(sources, '').groups, []);
  assert.equal(findSettings(sources, 'zzzz').status, 'No setting matches “zzzz”.');
  const [first] = aboutRows(null);
  assert.equal(whereOf({ ...(first ?? assert.fail()), tab: 'gone' as 'about' }), 'About');
});
