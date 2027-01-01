// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The notes of a new version, read and drawn.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { VIEWS } from '../../../src/views/updates/index';
import { readNotes } from '../../../src/views/updates/notes';
import { createFakeLink } from '../../support/fake-link';
import { renderView } from '../../support/render-view';

const view = VIEWS.find(({ id }) => id === 'updates.notes') ?? assert.fail('updates.notes');
const STATE = { mode: 'auto', phase: 'available', version: '2.0.0' };

test('the notes are those of the version the engine names', async () => {
  const link = createFakeLink({ 'updater-state': STATE });
  const get = (): Promise<{ ok: boolean; json: () => Promise<unknown> }> => Promise.resolve({ ok: true, json: () => Promise.resolve({ body: 'All new.' }) });
  assert.deepEqual(await readNotes(link, get), { version: '2.0.0', text: 'All new.' });
  await assert.rejects(readNotes(createFakeLink({ 'updater-state': { mode: 'auto', phase: 'current' } }), get), /No new version is known/);
});

test('the page shows the version, its address and the notes, as text alone', async (t) => {
  t.mock.method(globalThis, 'fetch', () => Promise.resolve(new Response(JSON.stringify({ body: '### Axiboard 2.0.0\n\nFaster \u001b]0;x\u0007lists.' }))));
  const screen = await renderView(view, {}, createFakeLink({ 'updater-state': STATE }), { width: 100, height: 30 });
  t.after(screen.destroy);
  const frame = await screen.frame();
  assert.match(frame, /Axiboard 2\.0\.0 · https:\/\/github\.com\/Axiumine\/axiboard\/releases\/tag\/v2\.0\.0/);
  assert.match(frame, /Faster lists\./);
});
