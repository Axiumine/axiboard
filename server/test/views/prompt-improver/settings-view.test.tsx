// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The prompt improver's settings.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { DEFAULT_SETTINGS, DEFAULT_TEMPLATE } from '@axiboard/shared/prompt-improver-model';
import { VIEWS } from '../../../src/views/prompt-improver/index';
import { createFakeLink } from '../../support/fake-link';
import { renderView } from '../../support/render-view';
import { select, viewOf } from '../knowledge/screen';

const view = viewOf(VIEWS, 'prompt-improver.settings');

async function show(template: string | null = null) {
  const info = { settings: { ...DEFAULT_SETTINGS, template }, defaultTemplate: DEFAULT_TEMPLATE, placeholders: [{ name: '{{prompt}}', description: 'the prompt' }], clis: ['claude'] };
  const link = createFakeLink({ 'get-prompt-improver-settings': info, 'set-prompt-improver-settings': { ok: true, settings: info.settings } });
  return { ...(await renderView(view, {}, link, { width: 120, height: 45 })), link };
}

const saved = (link: ReturnType<typeof createFakeLink>): unknown[] => link.callsOf('set-prompt-improver-settings').map((params) => params[0]);

test('a switch saves at once, a list after a pick', async () => {
  const screen = await show();
  assert.match(await screen.frame(), /\{\{prompt}} the prompt/);
  // The cursor starts on the first setting, past the title and what is said under it.
  assert.match(await screen.frame(), /› +Prompt improver:/);
  await select(screen, 'Prompt improver:');
  await screen.press('return');
  await select(screen, 'Context');
  await screen.press('return', 'escape', 'return', 'down', 'return');
  assert.deepEqual(saved(screen.link), [{ enabled: !DEFAULT_SETTINGS.enabled }, { context: 'none' }]);
  await screen.destroy();
});

test('numbers and models are typed; what is not a number is refused', async () => {
  const screen = await show();
  await select(screen, 'Last turns');
  await screen.press('return', 'escape', 'return');
  await screen.type('x');
  await screen.press('return');
  assert.match(await screen.frame(), /Write a whole number/);
  await select(screen, 'Model for Claude Code');
  await screen.press('return');
  await screen.type('opus');
  await screen.press('return');
  assert.deepEqual(saved(screen.link), [{ models: { ...DEFAULT_SETTINGS.models, claude: 'opus' } }]);
  await screen.destroy();
});

test('the improver prompt is edited, and yours can be reset', async () => {
  const screen = await show('Mine');
  await select(screen, 'Improver prompt: Yours');
  await screen.press('return', 'escape', 'return', 'ctrl+s');
  await select(screen, 'Reset the improver prompt');
  await screen.press('return');
  assert.deepEqual(saved(screen.link), [{ template: 'Mine' }, { template: null }]);
  await screen.destroy();
});

test('an empty improver prompt is asked again', async () => {
  const screen = await show(' ');
  await select(screen, 'Improver prompt');
  await screen.press('return', 'ctrl+s');
  assert.match(await screen.frame(), /The improver prompt is empty/);
  await screen.press('escape');
  assert.deepEqual(saved(screen.link), []);
  await screen.destroy();
});

test('a line of the help is not a setting', async () => {
  const screen = await show();
  await select(screen, '{{prompt}}');
  await screen.press('return');
  assert.deepEqual(saved(screen.link), []);
  await screen.destroy();
});
