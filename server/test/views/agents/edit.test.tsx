// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Instructions and settings of an agent: what is saved, what is asked before a change is lost, and the form itself.
import { AGENT_TOOL_GROUPS } from '@axiboard/shared/agent-profile';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fieldsOf } from '../../../../src/common/unknown-values';
import { changeOf, settingsFields } from '../../../src/views/agents/settings-form';
import type { FormValues } from '../../../src/ui/kit';
import { assertInOrder } from '../../support/in-order';
import { answer, notice, titleOfDialog } from '../screen';
import { at } from '../support/pick';
import { agent, engine, open, row, type Computer } from './fixtures';

const computer = (over: Computer = {}): Computer => ({
  'get-agent-profile': agent(),
  'get-agent-profiles': [row()],
  'get-agent-actions': [],
  'get-agent-sessions': { rows: [], total: 0 },
  'get-agent-tool-sets': [{ group: 'read', tools: [{ name: 'read_plan' }, { name: 'search_sessions' }] }],
  'update-agent-profile': {},
  ...over,
});

async function section(key: string, over: Computer = {}, answers: Record<string, unknown> = {}) {
  const link = engine(computer(over), answers);
  const screen = await open('agents.page', { focusOn: { id: 'a1' } }, link);
  await screen.press(key);
  return { link, screen };
}

test('instructions are written in the whole view and saved with ctrl+s', async () => {
  const { screen, link } = await section('2');
  await screen.press('e');
  assert.match(await screen.frame(), /Instructions · 18 characters/);
  await screen.type(' Twice.');
  await screen.press('ctrl+s');
  const [id, draft] = at(link.callsOf('update-agent-profile'), 0);
  assert.equal(id, 'a1');
  assert.match(String(fieldsOf(draft)['instructions']), /Twice\./);
  assert.equal(notice(screen), 'Saved. It applies to new conversations.');
  assert.match(await screen.frame(), /Revision 3/);
});

test('a refused save keeps the text in the editor, and leaving it asks first', async () => {
  const { screen } = await section('2', { 'update-agent-profile': { error: 'Too long' } });
  await screen.press('e');
  await screen.type(' More.');
  await screen.press('ctrl+s');
  assert.equal(notice(screen), 'Too long');
  assert.match(await screen.frame(), /More\./);
  await screen.press('escape');
  assert.ok(titleOfDialog(screen));
  await answer(screen, false);
  assert.match(await screen.frame(), /More\./);
  await screen.press('escape');
  await answer(screen, true);
  assert.match(await screen.frame(), /Revision 3 · 18 characters/);
});

test('an editor with nothing changed is left at once', async () => {
  const { screen } = await section('2', { 'get-agent-profile': agent({ instructions: '' }) });
  assert.match(await screen.frame(), /No instructions yet\. e writes them\./);
  await screen.press('e', 'escape');
  assert.match(await screen.frame(), /Revision 3 · 0 characters/);
});

const revisions = [
  { revision: 3, instructions: 'Read every change.', at: '2026-12-03T10:20:30Z', by: 'user' },
  { revision: 2, instructions: 'Read\n\nsome   changes.', at: '2026-12-02T08:00:00Z', by: 'session' },
];

test('h lists the revisions; one is read whole, compared, and restored only after a yes', async () => {
  const { screen, link } = await section('2', { 'get-agent-revisions': revisions, 'restore-agent-revision': {} });
  await screen.press('h');
  const [asked] = screen.hosts.dialogs.asked.get();
  assert.deepEqual(asked?.kind === 'pick' && asked.choices.map((one) => [one.title, one.detail]), [
    ['Revision 3 · user · 2026-12-03 10:20', 'Read every change.'],
    ['Revision 2 · session · 2026-12-02 08:00', 'Read some changes.'],
  ]);
  await answer(screen, null);
  await screen.press('h');
  await answer(screen, '3');
  assert.match(await screen.frame(), /Version 3 · .* · current/);
  assert.ok(!screen.hints().some((hint) => hint.keys === 'r'));
  await screen.press('escape', 'h');
  await answer(screen, '2');
  assertInOrder(await screen.frame(), 'Version 2', 'some');
  await screen.press('c');
  assertInOrder(await screen.frame(), 'From version 2 to version 3, the one in use', 'Read every change.');
  await screen.press('escape', 'r');
  assert.equal(titleOfDialog(screen), 'Restore revision 2?');
  await answer(screen, false);
  assert.equal(link.callsOf('restore-agent-revision').length, 0);
  await screen.press('r');
  await answer(screen, true);
  assert.deepEqual(link.callsOf('restore-agent-revision'), [['a1', 2]]);
  assert.match(await screen.frame(), /Revision 3 · 18 characters/);
});

test('an empty version says so, and a refused restore stays on it', async () => {
  const empty = [{ revision: 1, instructions: '', at: '2026-12-01T00:00:00Z', by: 'user' }];
  const { screen } = await section('2', { 'get-agent-revisions': empty, 'restore-agent-revision': { error: 'No such version' } });
  await screen.press('h');
  await answer(screen, '1');
  assert.match(await screen.frame(), /Empty\./);
  await screen.press('r');
  await answer(screen, true);
  assert.equal(notice(screen), 'No such version');
  assert.match(await screen.frame(), /Version 1/);
});

const sources = { accounts: [{ id: 'acc', dir: '/x', label: 'Work account', signedIn: true }], toolSets: [], codexModels: [], weeklyTokens: 0 };
const filled = (over: Parameters<typeof agent>[0], values: FormValues = {}): FormValues => ({ ...Object.fromEntries(settingsFields(agent(over), values, sources).map((field) => [field.id, field.value])), ...values });

test('a form left as it is saves what the agent already has, permissions and all', () => {
  for (const [cli, permissions] of [
    ['claude', { permissionMode: 'plan', dangerouslySkipPermissions: false }],
    ['claude', { permissionMode: null, dangerouslySkipPermissions: true }],
    ['claude', { permissionMode: 'default', dangerouslySkipPermissions: false }],
    ['codex', { codexSandbox: 'read-only', codexApproval: 'never', dangerouslySkipPermissions: false }],
    ['opencode', { dangerouslySkipPermissions: true }],
    ['claude', {}],
  ] as const) {
    const change = changeOf(filled({ cli, permissions, model: 'some-model', effort: cli === 'opencode' ? 'max' : '' }));
    assert.deepEqual(change.permissions, permissions, cli);
    assert.equal(change.model, 'some-model');
    assert.equal(change.cli, cli);
    assert.equal(change.toolGroups, null);
    assert.equal(change.effort, cli === 'opencode' ? 'max' : '');
  }
});

test('no two choices of a field are the same one, and Manual and the main account are saved as picked', () => {
  // 'default' is the id of the main Claude account (src/main/claude-accounts.ts), and the value of Manual.
  const all = { ...sources, accounts: [{ id: 'default', dir: '/home', label: 'Main account', signedIn: true }, ...sources.accounts] };
  for (const cli of ['claude', 'codex', 'opencode'] as const) {
    for (const field of settingsFields(agent({ cli }), {}, all)) {
      const ids = field.kind === 'choice' ? field.choices.map((choice) => choice.id) : [];
      assert.deepEqual(ids, [...new Set(ids)], `${cli}: ${field.id}`);
    }
  }
  assert.equal(changeOf(filled({ cli: 'claude' }, { 'claude:permissionMode': 'default' })).permissions?.permissionMode, 'default');
  assert.equal(changeOf(filled({ cli: 'claude', claudeConfigDir: 'default' })).claudeConfigDir, 'default');
});

test('another CLI starts with no model, effort, account or permissions of the one before', () => {
  const was = { cli: 'claude', model: 'opus', effort: 'high', claudeConfigDir: 'acc', permissions: { dangerouslySkipPermissions: true } } as const;
  const change = changeOf(filled(was, { cli: 'codex' }));
  assert.equal(change.model, '');
  assert.equal(change.effort, '');
  assert.equal(change.claudeConfigDir, '');
  assert.deepEqual(change.permissions, {});
  assert.equal(changeOf(filled(was)).claudeConfigDir, 'acc');
  assert.equal(changeOf(filled({ cli: 'claude' })).claudeConfigDir, '');
});

test('an account that is not known any more stays in the list, and is kept', () => {
  const field = settingsFields(agent({ claudeConfigDir: 'gone' }), {}, sources).find((one) => one.id === 'account');
  assert.ok(field?.kind === 'choice');
  assert.deepEqual(field.choices.at(-1), { id: 'gone', title: 'gone (not known)' });
  assert.equal(changeOf(filled({ claudeConfigDir: 'gone' })).claudeConfigDir, 'gone');
});

test('the help of a permission says what a session that calls the agent gets', () => {
  const field = settingsFields(agent(), {}, { ...sources, accounts: [] }).find((one) => one.id === 'claude:permissionMode');
  assert.equal(field?.help, 'For the sessions you start. When a session calls it, only what is stricter than the folder’s rules applies.');
});

test('a tool group switched off is left out, and with all of them on the agent is not limited', () => {
  const some = changeOf(filled({ toolGroups: ['read', 'plan'] }));
  assert.deepEqual(some.toolGroups, ['read', 'plan']);
  const all = changeOf(filled({ toolGroups: [...AGENT_TOOL_GROUPS] }));
  assert.equal(all.toolGroups, null);
  const help = settingsFields(agent(), {}, { ...sources, toolSets: [{ group: 'read', tools: [{ name: 'read_plan' }] }] }).find((field) => field.id === 'tools:read');
  assert.equal(help?.help, 'read_plan');
  assert.equal(changeOf({ ...filled({}), cli: 'nonsense' }).model, '');
});

test('a CLI the computer knows and this program does not has no permissions to offer', () => {
  const fields = settingsFields(agent(), { cli: 'another' }, sources);
  assert.deepEqual(
    fields.filter((field) => field.id.startsWith('another:')).map((field) => field.id),
    ['another:model', 'another:effort'],
  );
});

test('settings are saved with what was typed, and said', async () => {
  const { screen, link } = await section('8');
  await screen.press('tab');
  await screen.type(' two');
  await screen.press('ctrl+s');
  const draft = fieldsOf(at(link.callsOf('update-agent-profile'), 0)[1]);
  assert.equal(draft['name'], 'Reviewer two');
  assert.equal(notice(screen), 'Saved');
});

test('unsaved settings are asked about before another section is shown', async () => {
  const { screen } = await section('8');
  await screen.press('right');
  await screen.press('1');
  assert.ok(titleOfDialog(screen));
  await answer(screen, false);
  assert.match(await screen.frame(), /Claude account|‹ Codex ›/);
  await screen.press('1');
  await answer(screen, true);
  assert.match(await screen.frame(), /What it is for/);
});

test('escape leaves the settings, and an engine with no accounts still shows the form', async () => {
  const link = engine(computer(), {}, { missing: ['get-claude-accounts'] });
  const screen = await open('agents.page', { focusOn: { id: 'a1' } }, link);
  await screen.press('8');
  assert.match(await screen.frame(), /Account: Automatic account[^]*Automatic \(the project/);
  await screen.press('escape');
  assert.equal(link.callsOf('update-agent-profile').length, 0);
});

const codex = {
  'get-codex-models': [
    { slug: 'gpt-a', visible: true, efforts: [] },
    { slug: 'gpt-b', visible: false, efforts: [] },
  ],
};

test('the model is picked among the aliases of Claude Code, or written when it is another', async () => {
  const { screen, link } = await section('8');
  assert.match(await screen.frame(), /Anthropic, with your Claude login/);
  await screen.press('tab', 'tab', 'tab', 'right', 'ctrl+s');
  assert.equal(fieldsOf(at(link.callsOf('update-agent-profile'), 0)[1])['model'], 'fable');
  const other = await section('8', { 'get-agent-profile': agent({ model: 'claude-own' }) });
  assertInOrder(await other.screen.frame(), 'Another, written below', 'Name of the model', 'claude-own');
  await other.screen.press('tab', 'tab', 'tab', 'tab');
  await other.screen.type('-2');
  await other.screen.press('ctrl+s');
  assert.equal(fieldsOf(at(other.link.callsOf('update-agent-profile'), 0)[1])['model'], 'claude-own-2');
});

test('the models of Codex are offered, and OpenCode has a text to write one in', async () => {
  const { screen, link } = await section('8', { 'get-agent-profile': agent({ cli: 'codex', model: 'gpt-b' }) }, codex);
  assert.match(await screen.frame(), /‹ gpt-b ›/);
  await screen.press('tab', 'tab', 'tab', 'left', 'ctrl+s');
  assert.equal(fieldsOf(at(link.callsOf('update-agent-profile'), 0)[1])['model'], 'gpt-a');
  // One that is not listed is written in a field of its own, empty at first.
  const other = await section('8', { 'get-agent-profile': agent({ cli: 'codex', model: 'gpt-b' }) }, codex);
  await other.screen.press('tab', 'tab', 'tab', 'right');
  assertInOrder(await other.screen.frame(), 'Another, written below', 'Name of the model');
  await other.screen.press('tab');
  await other.screen.type('gpt-z');
  await other.screen.press('ctrl+s');
  assert.equal(fieldsOf(at(other.link.callsOf('update-agent-profile'), 0)[1])['model'], 'gpt-z');
  const opencode = await section('8', { 'get-agent-profile': agent({ cli: 'opencode' }) });
  assert.match(await opencode.screen.frame(), /provider\/model, as OpenCode lists it/);
});

test('the account says how a session there is paid', async () => {
  const start = (billing: string) => ({ ok: true, cli: 'claude', account: null, billing, problems: [], notes: [] });
  const claude = await section('8', { 'get-agent-profile': agent({ claudeConfigDir: 'acc' }), 'check-agent-start': start('subscription') }, { 'get-claude-accounts': { accounts: sources.accounts } });
  assert.match(await claude.screen.frame(), /Account: Work account · subscription/);
  assert.deepEqual(claude.link.callsOf('check-agent-start'), [[{ profileId: 'a1', projectId: null, projectPath: '' }]]);
  const other = await section('8', { 'get-agent-profile': agent({ cli: 'codex' }), 'check-agent-start': start('usage') });
  assert.match(await other.screen.frame(), /Account: Codex login · pay per use/);
  const unknown = await section('8', { 'check-agent-start': start('unknown') });
  assert.match(await unknown.screen.frame(), /Account: Automatic account · not known/);
});

const usage = (weeklyTokens: number) => ({ tokens: 0, costUsd: null, isPartial: false, sessions: 0, weeklyTokens });

test('the weekly limit is shown, and saved only when it was written', async () => {
  const shown = await section('8', { 'get-agent-usage': usage(500) });
  await shown.screen.press('shift+tab');
  assert.match(await shown.screen.frame(), /Tokens a week[^]*500/);
  const { screen, link } = await section('8', { 'set-agent-weekly-limit': { ok: true } });
  await screen.press('shift+tab');
  await screen.type('1,000');
  await screen.press('ctrl+s');
  assert.deepEqual(link.callsOf('set-agent-weekly-limit'), [['a1', 1000]]);
  assert.equal(notice(screen), 'Saved');
  const bad = await section('8');
  await bad.screen.press('shift+tab');
  await bad.screen.type('abc');
  await bad.screen.press('ctrl+s');
  assert.equal(notice(bad.screen), 'That is not a number of tokens.');
  assert.equal(bad.link.callsOf('update-agent-profile').length, 0);
});

test('the settings say that the CLI picked cannot start', async () => {
  const check = (id: unknown): unknown => (id === 'codex' ? { id, label: 'Codex', state: 'fix', text: 'Not found.' } : { id, state: 'ok' });
  const { screen } = await section('8', {}, { 'check-installation-part': check });
  assert.doesNotMatch(await screen.frame(), /Not found/);
  await screen.press('right');
  assert.match(await screen.frame(), /Codex: Not found\./);
});

test('the joiners of an emoji in the instructions stay in what is saved', async () => {
  const family = '\u{1F468}\u200D\u{1F469}\u200D\u{1F467}';
  const { screen, link } = await section('2', { 'get-agent-profile': agent({ instructions: `For ${family}` }) });
  await screen.press('e');
  await screen.type('!');
  await screen.press('ctrl+s');
  const [, draft] = at(link.callsOf('update-agent-profile'), 0);
  assert.equal(fieldsOf(draft)['instructions'], `!For ${family}`);
});
