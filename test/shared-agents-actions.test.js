// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The app's shortcut commands and the keys they take, an action's shortcut and words, and what a new session with an
// agent is started with (shared/src/agents-actions-*.ts). The phone reads the same ones.
const test = require('node:test');
const assert = require('node:assert/strict');
const paths = require('../testing/paths');

const shared = (name) => require(paths.file(`shared/src/${name}.ts`));
const { GROUPS, COMMANDS, isCommandId, firstKeys, keysFor, bindingsFor, holderOf, readChanges } = shared('agents-actions-commands');
const { keysOf, isKeys, showKeys, refusal, usedByTerminal } = shared('agents-actions-keys');
const { whyNotStartable, checkKeys } = shared('agents-actions-model');
const { startableAgents, unavailableChoice, defaultAgentOf, defaultFirst, agentFormDefaults, agentStartOptions } = shared('agents-actions-start');
const words = shared('agents-actions-text');

test('every command has one id, a group of the list and keys as a press writes them, none of them twice', () => {
  assert.equal(new Set(COMMANDS.map((one) => one.id)).size, COMMANDS.length);
  for (const { id, group, label, mac, other } of COMMANDS) {
    assert.ok(GROUPS.includes(group), id);
    assert.ok(label, id);
    for (const keys of [mac, other]) assert.ok(keys === null || isKeys(keys), `${id} ${keys}`);
  }
  for (const side of ['mac', 'other']) {
    const used = COMMANDS.map((one) => one[side]).filter(Boolean);
    assert.equal(new Set(used).size, used.length, side);
  }
});

test('a command has its first keys of the system, until the user changes them or gives them to another', () => {
  assert.equal(firstKeys('new', true), 'Cmd+KeyN');
  assert.equal(firstKeys('new', false), null);
  assert.equal(firstKeys('commands', false), 'Ctrl+Shift+KeyK');
  assert.equal(firstKeys('no-such', true), null);
  assert.equal(keysFor('commands', {}, true), 'Cmd+Shift+KeyK');
  assert.equal(keysFor('commands', { commands: null }, true), null);
  assert.equal(keysFor('commands', { commands: 'Cmd+KeyJ' }, true), 'Cmd+KeyJ');
  assert.equal(keysFor('commands', { stop: 'Cmd+Shift+KeyK' }, true), null);
  assert.equal(keysFor('stop', {}, true), null);
  assert.equal(holderOf('Cmd+Shift+KeyK', { stop: 'Cmd+Shift+KeyK' }, true), 'stop');
  assert.equal(holderOf('Cmd+Shift+KeyK', {}, true), 'commands');
  assert.equal(holderOf('Ctrl+Alt+KeyQ', {}, false), null);
  assert.equal(bindingsFor({}, false).has('Cmd+KeyN'), false);
  assert.equal(bindingsFor({}, true).get('Cmd+KeyN'), 'new');
});

test('of the saved changes only known commands with real keys or none are read', () => {
  assert.equal(isCommandId('stop'), true);
  assert.equal(isCommandId('toString'), false);
  assert.equal(isCommandId(3), false);
  assert.deepEqual(readChanges(null), {});
  assert.deepEqual(readChanges('stop'), {});
  assert.deepEqual(readChanges({ stop: 'Cmd+KeyQ', fork: null, rename: 'nonsense+', nobody: 'Cmd+KeyQ', star: 4 }), { stop: 'Cmd+KeyQ', fork: null });
});

test('a press is written with its modifiers in one order, then the letter it types or its place', () => {
  assert.equal(keysOf({ key: 'n', code: 'KeyB', shiftKey: true, metaKey: true, ctrlKey: true, altKey: true }), 'Cmd+Ctrl+Alt+Shift+KeyN');
  assert.equal(keysOf({ key: '[', code: 'BracketLeft', metaKey: true }), 'Cmd+BracketLeft');
  assert.equal(keysOf({ key: 'Meta', code: 'MetaLeft', metaKey: true }), null);
  assert.equal(keysOf({ code: 'CapsLock' }), null);
  assert.equal(keysOf({}), null);
});

test('only a combination written that way is read as keys', () => {
  assert.equal(isKeys('Cmd+Shift+KeyN'), true);
  assert.equal(isKeys('F5'), true);
  assert.equal(isKeys('Shift+Cmd+KeyN'), false);
  assert.equal(isKeys('Cmd+ShiftLeft'), false);
  assert.equal(isKeys('Cmd+n'), false);
  assert.equal(isKeys(7), false);
});

test('keys are shown as the system writes them', () => {
  assert.equal(showKeys(null, true), '');
  assert.equal(showKeys('Cmd+Ctrl+Alt+Shift+KeyN', true), '⌃⌥⇧⌘N');
  assert.equal(showKeys('Cmd+Shift+BracketLeft', false), 'Win+Shift+[');
  assert.equal(showKeys('Ctrl+Digit1', false), 'Ctrl+1');
});

test('a shortcut cannot take a key of text, of the system, or one with nothing held', () => {
  assert.match(refusal('Cmd+Enter', true), /writes, moves or edits/);
  assert.equal(refusal('Cmd+KeyC', true), '⌘C already does something in the editor, the menus or the system.');
  assert.equal(refusal('Ctrl+KeyC', false), 'Ctrl+C already does something in the editor, the menus or the system.');
  assert.match(refusal('Cmd+KeyQ', true), /already does/);
  assert.match(refusal('Alt+F4', false), /already does/);
  assert.equal(refusal('Shift+KeyJ', true), 'Hold ⌘ or ⌃ with a key.');
  assert.equal(refusal('KeyJ', false), 'Hold Ctrl or Alt with a key.');
  assert.equal(refusal('F5', false), null);
  assert.match(refusal('Alt+KeyJ', true), /types a character/);
  assert.equal(refusal('Alt+KeyJ', false), null);
  assert.equal(refusal('Cmd+Alt+KeyJ', true), null);
  assert.equal(refusal('Ctrl+Alt+KeyJ', true), null);
});

test('a terminal gets what has no Cmd, but for most of Ctrl+Shift', () => {
  assert.equal(usedByTerminal('Cmd+KeyJ'), false);
  assert.equal(usedByTerminal('Ctrl+KeyJ'), true);
  assert.equal(usedByTerminal('Alt+KeyJ'), true);
  assert.equal(usedByTerminal('F5'), true);
  assert.equal(usedByTerminal('Ctrl+Shift+KeyJ'), false);
  assert.equal(usedByTerminal('Ctrl+Shift+Minus'), true);
});

test('an agent starts only when it is approved and not archived', () => {
  assert.equal(whyNotStartable({ status: 'active', approved: true }), '');
  assert.equal(whyNotStartable({ status: 'archived', approved: true }), 'This agent is archived.');
  assert.equal(whyNotStartable({ status: 'active', approved: false }), 'Approve this agent before its first session.');
});

test('the keys of an action are refused when a command or another action has them, and warned when a terminal loses them', () => {
  const context = { changes: {}, actions: [{ id: 'a1', name: 'Release notes', shortcut: 'Ctrl+Alt+KeyN' }], mac: false };
  assert.deepEqual(checkKeys('', 'a1', context), { refused: '', warning: '' });
  assert.equal(checkKeys('Ctrl+Shift+KeyK', undefined, context).refused, 'Ctrl+Shift+K is already the shortcut of “Commands”.');
  assert.equal(checkKeys('Ctrl+Alt+KeyN', 'a2', context).refused, 'Ctrl+Alt+N is already the shortcut of “Release notes”.');
  const own = checkKeys('Ctrl+Alt+KeyN', 'a1', context);
  assert.equal(own.refused, '');
  assert.match(own.warning, /^In a terminal Ctrl\+Alt\+N goes to this action/);
  assert.deepEqual(checkKeys('Ctrl+Shift+Digit7', 'a1', context), { refused: '', warning: '' });
  assert.match(checkKeys('KeyN', 'a1', context).refused, /^Hold /);
});

const row = (id, more = {}) => ({ id, name: `Agent ${id}`, status: 'active', approved: true, cli: 'claude', ...more });

test('a session is offered the agents that can start, the default first', () => {
  const agents = [row('a'), row('b', { approved: false }), row('c', { status: 'paused' }), row('d')];
  assert.deepEqual(
    startableAgents(agents).map((one) => one.id),
    ['a', 'd'],
  );
  assert.deepEqual(unavailableChoice(agents, 'b'), { id: 'b', label: 'Agent b (cannot start)' });
  assert.equal(unavailableChoice(agents, 'a'), null);
  assert.equal(unavailableChoice(agents, 'gone'), null);
  assert.equal(unavailableChoice(agents, ''), null);
  const defaults = { project: 'd', tracks: { t1: 'a' } };
  assert.equal(defaultAgentOf(defaults, 't1'), 'a');
  assert.equal(defaultAgentOf(defaults, 't2'), 'd');
  assert.equal(defaultAgentOf(defaults, null), 'd');
  assert.equal(defaultAgentOf(null, 't1'), null);
  assert.equal(defaultAgentOf({ project: null, tracks: {} }, undefined), null);
  assert.deepEqual(
    defaultFirst(agents, 'd').map((one) => one.id),
    ['d', 'a', 'b', 'c'],
  );
  assert.deepEqual(
    defaultFirst(agents, null).map((one) => one.id),
    ['a', 'b', 'c', 'd'],
  );
});

test('the form of a session with an agent shows the folder, what the agent brings over it and the account that wins', () => {
  const agent = { cli: 'claude', model: 'opus', effort: '', permissions: { permissionMode: 'plan' }, claudeConfigDir: '/accounts/fernwood' };
  assert.deepEqual(agentFormDefaults({ agent, cli: 'claude', folder: { model: 'sonnet', chrome: true } }), { model: 'opus', chrome: true, permissionMode: 'plan', claudeConfigDir: '/accounts/fernwood' });
  assert.equal(agentFormDefaults({ agent, cli: 'claude', folder: {}, projectAccount: '/accounts/tidewater' }).claudeConfigDir, '/accounts/tidewater');
  const onCodex = agentFormDefaults({ agent, cli: 'codex', folder: {} });
  assert.equal('claudeConfigDir' in onCodex, false);
  assert.equal('model' in onCodex, false);
});

test('a start sends the settings of the folder for that CLI, what the user changed, and the agent', () => {
  const folder = { model: 'sonnet', codexModel: 'm', unknown: 1 };
  assert.deepEqual(agentStartOptions('ag1', 'claude', folder, {}), { model: 'sonnet', runtime: 'claude', agentProfileId: 'ag1' });
  assert.deepEqual(agentStartOptions('ag1', 'claude', folder, { model: 'opus' }), { model: 'opus', runtime: 'claude', agentProfileId: 'ag1', agentOverrides: { model: 'opus' } });
  assert.equal('model' in agentStartOptions('ag1', 'codex', folder, {}), false);
});

test('the words of actions and of the check before a start say the name and lead to the right place', () => {
  assert.equal(words.deleteActionQuestion('Notes'), 'Delete the action "Notes"?');
  assert.equal(words.selectTextFirst('Explain'), 'Select some text first: “Explain” works on a selection.');
  assert.equal(words.branchWords('main'), 'main');
  assert.equal(words.branchWords(''), 'the current branch');
  assert.equal(words.startFixLabel({ tab: 'overview' }), 'Open the agent');
  assert.equal(words.startFixLabel({ settings: 'agents' }), 'Open CLIs');
  assert.equal(words.startFixLabel({ settings: 'application' }), 'Open Settings');
  assert.deepEqual(words.START_FIXES['cli-off'], { settings: 'agents' });
  assert.deepEqual(words.BLANK_ACTION, { name: '', prompt: '', opens: 'ask', shortcut: '' });
  const { AGENT_PLACEHOLDERS } = shared('agent-knowledge');
  assert.deepEqual(Object.keys(words.PLACEHOLDER_MEANINGS).sort(), [...AGENT_PLACEHOLDERS].sort());
});
