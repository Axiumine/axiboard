// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import assert from 'node:assert/strict';
import { test, type TestContext } from 'node:test';
import { VIEWS } from '../../../src/views/settings/index';
import { createFakeLink, type FakeLink } from '../../support/fake-link';
import { renderView, type Rendered } from '../../support/render-view';
import { infoWith } from './fixtures';

const view = VIEWS.find(({ id }) => id === 'settings.folder') ?? assert.fail('settings.folder');

async function open(t: TestContext, link: FakeLink, folder?: string): Promise<Rendered> {
  const screen = await renderView(view, folder ? { projectId: 'p', folder } : { projectId: 'p' }, link, { width: 120, height: 40 });
  t.after(screen.destroy);
  return screen;
}

function engine(): FakeLink {
  let own: Record<string, unknown> = {};
  return createFakeLink({
    'get-global-settings': infoWith(),
    'get-folder-settings': () => own,
    'set-folder-settings': (_key: string, patch: Record<string, unknown>) => {
      own = { ...own, ...patch };
      return { ok: true, settings: own };
    },
  });
}

test('a folder follows the global settings until it has its own', async (t) => {
  const link = engine();
  const screen = await open(t, link, '/work');
  const frame = await screen.frame();
  for (const text of ['/work', 'Permission Mode', '(global default)', '(last choice)']) assert.ok(frame.includes(text), text);
  await screen.click('Permission Mode');
  assert.match(await screen.frame(), /\[x] Use my last choice/);
  await screen.click('Chrome');
  assert.match(await screen.frame(), /\[x] Use global default/);
  await screen.press('return');
  assert.match(await screen.frame(), /Follows the global/);
  assert.equal(link.callsOf('set-folder-settings').length, 0);
  await screen.press('u');
  assert.match(await screen.frame(), /\[ ] Use global default/);
  await screen.press('return');
  assert.deepEqual(link.callsOf('set-folder-settings'), [
    ['project:/work', { chrome: false }],
    ['project:/work', { chrome: true }],
  ]);
  assert.match(await screen.frame(), /✓ Saved/);
});

test('a project with no folder says so', async (t) => {
  const screen = await open(t, engine());
  assert.match(await screen.frame(), /This project has no folder/);
});
