// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { licenceDocuments } from '../../../src/views/settings/about';
import { VIEWS } from '../../../src/views/settings/index';
import { createFakeLink } from '../../support/fake-link';
import { renderView } from '../../support/render-view';

const view = VIEWS.find(({ id }) => id === 'settings.licences') ?? assert.fail('settings.licences');

const DOCUMENTS = [
  { id: 'product', title: 'Product licence', kind: 'text', available: true },
  { id: 'gh', title: 'GitHub CLI', kind: 'text', available: false },
  { id: 'chromium', title: 'Chromium', kind: 'page', available: true },
];

test('a document of the list is read beside it; one this copy lacks is not', async (t) => {
  const link = createFakeLink({}, { computer: { 'license-documents-list': DOCUMENTS, 'license-documents-read': (id: string) => ({ text: `The whole text of ${id}` }) } });
  const screen = await renderView(view, {}, link, { width: 120, height: 30 });
  t.after(screen.destroy);
  const first = await screen.frame();
  for (const text of ['The licence of Axiboard', 'Product licence', 'not in this copy', 'Open a document to read it']) assert.ok(first.includes(text), text);
  assert.ok(!first.includes('Chromium'));
  await screen.press('return');
  assert.match(await screen.frame(), /The whole text of product/);
  await screen.press('escape');
  await screen.click('GitHub CLI');
  await screen.press('return');
  assert.equal(link.callsOf('license-documents-read').length, 1);
});

test('an answer of the engine that is not a document says so', async () => {
  const engine = (list: unknown, read: unknown) => licenceDocuments(createFakeLink({}, { computer: { 'license-documents-list': list, 'license-documents-read': read } }));
  assert.deepEqual(await engine([...DOCUMENTS, { id: 'bad' }, null], null).list(), DOCUMENTS);
  assert.deepEqual(await engine({ error: 'No.' }, null).list(), []);
  assert.deepEqual(await engine([], { error: 'Missing.' }).read('a'), { error: 'Missing.' });
  assert.deepEqual(await engine([], null).read('a'), { error: 'This document cannot be read.' });
});
