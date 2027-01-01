// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The settings of a project's factory: the form that saves what changed, and what is done at once from its menu.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { currentForm } from '@axiboard/shared/factory-settings-form';
import type { ProviderStatus } from '@axiboard/shared/factory-types';
import type { FullState } from '@axiboard/shared/factory-run-view';
import { settingsFields, withValue } from '../../../src/views/factory/settings-fields';
import { VIEWS } from '../../../src/views/factory/index';
import { FOLDERS, settings, state } from '../../support/factory-data';
import { show } from '../../support/work';

const full = (over: Parameters<typeof settings>[0] = {}): FullState => ({ ...state(), settings: settings(over) });
const formOf = (factory: FullState) =>
  currentForm(
    null,
    factory.settings,
    FOLDERS.map((one) => one.path),
    FOLDERS,
  );

test('every setting is a field, and changing one changes the draft', () => {
  const factory = full({ providers: { intake: 'codex', spec: 'opencode', build: 'opencode' }, providerModels: { build: 'openrouter/a/b' }, opencodeOffered: true, defaultFolder: '/p' });
  const form = formOf(factory);
  const ids = settingsFields(form, factory).map((field) => field.id);
  for (const id of ['defaultFolder', 'issueLabel', 'trustedBots', 'folder:0:checkCommand', 'folder:0:screenshotCommand', 'folder:0:askOnTestRemoval', 'concurrency', 'anyHours', 'judgeUsd', 'provider:intake', 'codex:intake', 'opencode:spec', 'claude:approve', 'provider:review']) {
    assert.ok(ids.includes(id), id);
  }
  const change = (id: string, value: string | boolean) => withValue(form, factory, { id, value }).draft;
  assert.equal(change('concurrency', '5').concurrency, '5');
  assert.equal(change('folder:0:baseBranch', 'dev').folders['/p']?.baseBranch, 'dev');
  assert.equal(change('folder:9:baseBranch', 'dev'), form.draft);
  assert.equal(change('provider:intake', 'claude').providers.intake ?? 'claude', 'claude');
  assert.equal(change('claude:build', 'haiku').models.build, 'haiku');
  assert.equal(change('codex:intake', 'gpt').providerModels.intake, 'gpt');
  assert.match(change('opencode:spec', 'a/b').providerModels.spec ?? '', /a\/b/);
  const rule = ids.find((id) => id.startsWith('rule:')) ?? '';
  assert.notEqual(rule, '');
  assert.ok(change(rule, '1').rules);
  assert.equal(withValue(form, factory, { id: 'claude:review', value: 'haiku' }).draft.models.build, form.draft.models.build);
});

test('a folder with no screenshots and no review switches, and hours of their own', () => {
  const factory: FullState = { ...full({ hours: { from: 9, to: 18 } }), folders: [{ path: '/q', baseBranch: 'main', baseAuto: false, checkCommand: '', checkAuto: false, submodules: false }] };
  const ids = settingsFields(currentForm(null, factory.settings, ['/q'], factory.folders ?? []), factory).map((field) => field.id);
  assert.ok(ids.includes('hoursFrom'));
  assert.ok(!ids.includes('folder:0:screenshotCommand'));
  const bare: FullState = { ...factory, settings: { ...factory.settings } };
  delete bare.settings.rules;
  delete bare.folders;
  delete bare.defaultFolder;
  assert.ok(!settingsFields(currentForm(null, bare.settings, [], []), bare).some((field) => field.id.startsWith('rule:')));
  // With no folder at all, a field of one changes nothing.
  const form = currentForm(null, bare.settings, [], []);
  assert.equal(withValue(form, bare, { id: 'folder:0:baseBranch', value: 'dev' }), form);
});

const open = (factory = state(), more: Parameters<typeof show>[2] = {}, options: Parameters<typeof show>[3] = {}) =>
  show(VIEWS, { projectId: 'p1', focusOn: { screen: 'settings' } }, { 'get-factory-state': factory, 'factory-action': { ok: true }, 'get-project-tree': { projects: [] }, 'save-factory-settings': { ok: true, settings: factory.settings }, ...more }, { height: 60, ...options });

const actions = (view: Awaited<ReturnType<typeof open>>): unknown[] => view.link.callsOf('factory-action').map(([, action]) => action);

test('ctrl+s saves what changed and says it did', async () => {
  const view = await open();
  await view.press('right');
  await view.press('ctrl+s');
  assert.deepEqual(view.link.callsOf('save-factory-settings')[0], ['p1', { defaultFolder: '/p' }]);
  assert.match(view.noticed(), /Saved/);
  // What was changed and not saved is asked about before it is left.
  // The first turn goes back to what the computer kept: the second differs from it.
  await view.press('right', 'right', 'escape');
  assert.match(view.asked(), /your factory settings/);
  await view.answer(false);
  view.link.answer('save-factory-settings', { error: 'No such folder' });
  await view.press('ctrl+s');
  assert.equal(view.noticed(), 'No such folder');
  await view.press('escape');
  await view.answer(true);
  assert.ok((await view.frame()).includes('Needs you'));
  await view.destroy();
});

test('ctrl+o gives and takes back the consents', async () => {
  const view = await open(state({ settings: settings({ mergeConsentAt: '2026-12-01T00:00:00Z' }) }));
  await view.press('ctrl+o');
  await view.answer(null);
  await view.press('ctrl+o');
  await view.answer('consent:merge');
  await view.answer(false);
  await view.press('ctrl+o');
  await view.answer('consent:merge');
  await view.answer(true);
  await view.press('ctrl+o');
  await view.answer('consent:unprotected');
  await view.answer(true);
  await view.answer(null);
  await view.press('ctrl+o');
  await view.answer('consent:unprotected');
  await view.answer(true);
  await view.answer('Demo');
  await view.press('ctrl+o');
  await view.answer('off');
  await view.answer(true);
  assert.deepEqual(actions(view), [
    { op: 'revoke', what: 'merge' },
    { op: 'consent', what: 'unprotected', typed: 'Demo' },
    { op: 'revoke', what: 'enable' },
  ]);
  await view.destroy();
});

test('ctrl+o sets the providers, the key and the folder check', async () => {
  const providers: ProviderStatus = { codex: { available: true, version: '1', auth: 'chatgpt', supported: true }, opencode: { available: true, version: '1' }, openrouterKey: true };
  const preflight = { ok: true, local: true, maxLevel: 'pr', repo: null, items: [{ key: 'git', ok: true, text: 'A git repository' }] };
  const view = await open(state({ providers, providerQuota: {} }), { 'factory-preflight': preflight });
  await view.press('ctrl+o');
  await view.answer('provider:codex');
  await view.answer(false);
  await view.press('ctrl+o');
  await view.answer('provider:codex');
  await view.answer(true);
  await view.press('ctrl+o');
  await view.answer('offer');
  await view.press('ctrl+o');
  await view.answer('key');
  await view.answer('  ');
  await view.press('ctrl+o');
  await view.answer('key');
  await view.answer('sk-test');
  await view.press('ctrl+o');
  await view.answer('forget-key');
  await view.press('ctrl+o');
  await view.answer('check');
  await view.answer(null);
  await view.press('ctrl+o');
  await view.answer('check');
  await view.answer('/p');
  assert.match(view.asked(), /A git repository/);
  await view.answer(true);
  assert.deepEqual(actions(view), [
    { op: 'provider-consent', provider: 'codex', on: true },
    { op: 'opencode-offered', on: true },
    { op: 'provider-key', provider: 'openrouter', key: 'sk-test' },
    { op: 'provider-key', provider: 'openrouter', key: null },
  ]);
  await view.destroy();
});

test('ctrl+o takes back a consent, stops offering OpenCode after a yes and picks its model', async () => {
  const factory = state({ settings: settings({ opencodeOffered: true, providers: { spec: 'opencode' }, providerConsents: { codex: '2026-12-01T00:00:00Z' } }) });
  const models = {
    readAt: '2026-12-01T00:00:00Z',
    stale: false,
    models: [
      { id: 'a/one', name: 'One', free: true, contextLength: 1000, promptUsd: 0, completionUsd: 0, tools: true, structuredOutputs: true },
      { id: 'a/two', name: 'Two', free: false, contextLength: null, promptUsd: 1, completionUsd: 2, tools: false, structuredOutputs: false },
    ],
  };
  const view = await open(factory, { 'factory-models': models });
  await view.press('ctrl+o');
  await view.answer('provider:codex');
  await view.answer(true);
  await view.press('ctrl+o');
  await view.answer('offer');
  await view.answer(false);
  await view.press('ctrl+o');
  await view.answer('offer');
  await view.answer(true);
  await view.press('ctrl+o');
  await view.answer('model');
  await view.answer(null);
  await view.press('ctrl+o');
  await view.answer('model');
  await view.answer('spec');
  assert.deepEqual(view.offered(), ['a/one', 'a/two']);
  await view.answer(null);
  await view.press('ctrl+o');
  await view.answer('model');
  await view.answer('spec');
  await view.answer('a/one');
  await view.press('ctrl+s');
  assert.match(JSON.stringify(view.link.callsOf('save-factory-settings').at(-1)), /a\/one/);
  assert.deepEqual(actions(view), [
    { op: 'provider-consent', provider: 'codex', on: false },
    { op: 'opencode-offered', on: false },
  ]);
  await view.destroy();
});

test('a computer that lists no models offers no choice of one', async () => {
  const view = await show(VIEWS, { projectId: 'p1', focusOn: { screen: 'settings' } }, { 'get-factory-state': state() }, { link: { missing: ['factory-models', 'set-agent-project-role'] } });
  await view.press('ctrl+o');
  assert.ok(!view.offered().includes('model'));
  assert.ok(!view.offered().includes('reviewers'));
  assert.deepEqual(view.link.callsOf('get-factory-state')[0], ['p1']);
  await view.answer(null);
  await view.destroy();
});

test('a state with no folder offers none to check, and saves with none', async () => {
  const bare = state();
  delete bare.folders;
  const view = await open(bare);
  await view.press('ctrl+o');
  await view.answer('check');
  assert.deepEqual(view.offered(), []);
  await view.answer(null);
  await view.destroy();
});

test('what Codex is here is said under its name', async () => {
  const view = await open();
  assert.match(await view.frame(), /Codex: /);
  await view.destroy();
});
