// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { licenceChoices, licenceDocuments, licenceRows, licenceText, sourceRow, versionRow } from '../../../src/views/settings/about';
import { findSettings, rowsOfTab, whereOf } from '../../../src/views/settings/search';
import { createFakeLink } from '../../support/fake-link';
import { infoWith } from './fixtures';

const available = { state: { mode: 'auto', phase: 'available', version: '2.0.0' }, version: '1.0.0' } as const;

test('the version, the source code and the licences are rows of Application', async () => {
  assert.deepEqual([versionRow('1.0.0').value, versionRow(null).value, sourceRow().value], ['v1.0.0', 'unknown', 'github.com/Axiumine/axiboard']);
  assert.deepEqual(
    licenceRows().map(({ opens, section }) => [opens, section]),
    [['settings.licences', 'About & licenses']],
  );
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
  assert.deepEqual(
    rowsOfTab('agents', {}).map(({ opens }) => opens),
    ['access.apps'],
  );
  // In the desktop's order, after its settings.
  assert.deepEqual(
    rowsOfTab('application', {}).map(({ title }) => title),
    ['Set up Axiboard', 'Phone access', 'Licenses', 'Check of the installation', 'Version', 'Source code', 'Space on disk', 'Donate'],
  );
  assert.deepEqual(
    (['squads', 'improver', 'knowledge', 'installers', 'shortcuts'] as const).flatMap((tab) => rowsOfTab(tab, {}).map(({ id }) => id)),
    ['agents.settings:squads', 'agents.settings:agents', 'agents.settings:repositories', 'agents.settings:files', 'prompt-improver.settings', 'knowledge.program', 'installers.list', 'shortcuts.settings'],
  );
  assert.deepEqual([rowsOfTab('claude', {}), rowsOfTab('editor', {}), rowsOfTab('features', {})], [[], [], []]);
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
});
