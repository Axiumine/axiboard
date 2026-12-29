// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import assert from 'node:assert/strict';
import { test } from 'node:test';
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
  const link = createFakeLink();
  // Not yet among the computer's methods in computer-methods.ts: see about.ts.
  link.answer('license-documents-list' as never, DOCUMENTS);
  link.answer('license-documents-read' as never, (id: string) => ({ text: `The whole text of ${id}` }));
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
  assert.equal(link.callsOf('license-documents-read' as never).length, 1);
});
