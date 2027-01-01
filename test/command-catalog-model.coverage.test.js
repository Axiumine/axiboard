// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// shared/src/command-catalog-model.ts: the branches of the catalog's rules
// the main test of the module does not reach (odd inputs, every badge).
const test = require('node:test');
const assert = require('node:assert/strict');
const M = require('../shared/src/command-catalog-model.ts');

const e = (over) => ({ cli: 'claude', kind: 'slash', source: 'official-docs', description: '', ...over });
const clear = e({ id: 'c', command: '/clear', name: 'clear', aliases: ['reset'], description: 'Start over' });
const compact = e({ id: 'k', command: '/compact', name: 'compact', description: 'Free up context', group: 'session' });
const review = e({ id: 'r', command: '$review', name: 'review', kind: 'skill', source: 'user', origin: 'my-plugin' });
const mcp = e({ id: 'm', command: '/mcp__srv__run', name: 'mcp__srv__run', kind: 'mcp' });
const flag = e({ id: 'f', command: '--model', name: 'model', kind: 'flag' });
const cliCmd = e({ id: 'x', command: 'claude mcp list', name: 'mcp list', kind: 'cli', example: 'claude mcp list --json' });
const key = e({ id: 's', command: 'Ctrl+C', name: 'Ctrl+C', kind: 'shortcut' });
const all = [clear, compact, review, mcp, flag, cliCmd, key];

test('the tabs table is exported, and an entry without a known kind is a command', () => {
  assert.deepEqual(
    M.TABS.map((t) => t.id),
    ['commands', 'custom', 'agents', 'mcp', 'cli', 'shortcuts'],
  );
  assert.equal(M.tabOf(undefined), 'commands');
  assert.equal(M.tabOf({ kind: 'odd' }), 'commands');
  assert.equal(M.tabOf(review), 'custom');
  assert.deepEqual(M.tabsFor(null), []);
  assert.deepEqual(
    M.tabsFor({ entries: all, target: 'agent' }).map((t) => t.id),
    ['commands', 'custom', 'mcp', 'cli', 'shortcuts'],
  );
  assert.equal(M.tabsFor({ entries: all, target: 'terminal' })[0].id, 'cli');
  assert.deepEqual(
    M.tabsFor({ entries: [cliCmd, clear], target: 'terminal' }).map((t) => t.id),
    ['cli', 'commands'],
  );
  assert.deepEqual(
    M.tabsFor({ entries: [cliCmd, clear], target: 'agent' }).map((t) => t.id),
    ['commands', 'cli'],
  );
  assert.deepEqual(
    M.tabsFor({ entries: [cliCmd], target: 'terminal' }).map((t) => t.id),
    ['cli'],
  );
});

test('a search ranks by name, word, part of a name, then description, within a tab', () => {
  const names = (list) => list.map((x) => x.id);
  assert.deepEqual(names(M.searchCommands(all, '/clear')), ['c']);
  assert.deepEqual(names(M.searchCommands(all, 'res')), ['c']);
  assert.deepEqual(names(M.searchCommands(all, 'srv')), ['m']);
  assert.deepEqual(names(M.searchCommands(all, 'ear')), ['c']);
  assert.deepEqual(names(M.searchCommands(all, 'context')), ['k']);
  assert.deepEqual(names(M.searchCommands(all, 'session')), ['k']);
  assert.deepEqual(names(M.searchCommands(all, 'my-plugin')), ['r']);
  assert.deepEqual(names(M.searchCommands(all, 'nothing like this')), []);
  assert.deepEqual(names(M.searchCommands(all, '', { tab: 'custom' })), ['r']);
  assert.deepEqual(names(M.searchCommands(all, '', { limit: 2 })), ['c', 'k']);
  assert.deepEqual(names(M.searchCommands(null, 'x')), []);
  assert.deepEqual(names(M.searchCommands(all, undefined)), names(all));
});

test('with an order of tabs the matches stay grouped by tab, and a tab not listed goes last', () => {
  const entries = [e({ id: 'a', command: '/mcp', name: 'mcp' }), e({ id: 'b', command: 'claude mcp', name: 'mcp', kind: 'cli' }), e({ id: 'c', command: '/mcp2', name: 'mcp2', kind: 'mcp' })];
  assert.deepEqual(
    M.searchCommands(entries, 'mcp', { tabs: ['cli', 'commands'] }).map((x) => x.id),
    ['b', 'a', 'c'],
  );
  assert.deepEqual(
    M.searchCommands(entries, 'mcp').map((x) => x.id),
    ['a', 'b', 'c'],
  );
});

test('what is typed at the start of a prompt is a command when the catalog starts its commands so', () => {
  const agent = { target: 'agent', entries: [clear, review, mcp, key, e({ id: 'n', command: '', name: '', kind: 'slash' })] };
  assert.deepEqual(M.typedCommand('/comp'), { sigil: '/', query: 'comp' });
  assert.deepEqual(M.typedCommand('@rev'), { sigil: '@', query: 'rev' });
  assert.equal(M.typedCommand('/a b'), null);
  assert.equal(M.typedCommand(undefined), null);
  assert.deepEqual(M.typedCommand('$rev', agent), { sigil: '$', query: 'rev' });
  assert.equal(M.typedCommand('@rev', agent), null);
  assert.equal(M.typedCommand('/cl', { target: 'terminal', entries: agent.entries }), null);
  assert.equal(M.typedCommand('/cl', { target: 'agent' }), null);
});

test('suggestions complete a name only, all of them for a bare sigil', () => {
  const agent = { target: 'agent', entries: [clear, compact, review, mcp, key, e({ id: 'n', command: '', kind: 'slash' })] };
  const ids = (text, options) => M.suggestionsFor(agent, text, options).map((x) => x.id);
  assert.deepEqual(ids('/'), ['c', 'k', 'm']);
  assert.deepEqual(ids('/', { limit: 1 }), ['c']);
  assert.deepEqual(ids('/co'), ['k']);
  assert.deepEqual(ids('/context'), []);
  assert.deepEqual(ids('$'), ['r']);
  assert.deepEqual(ids('hello'), []);
  assert.deepEqual(M.suggestionsFor(null, '/c'), []);
  assert.deepEqual(M.suggestionsFor({ target: 'agent' }, '/'), []);
  assert.deepEqual(M.suggestionsFor({ target: 'agent', entries: null }, '/c'), []);
});

test('control characters never reach a session, and a name is plain or nothing', () => {
  assert.equal(M.cleanText('a\u001b[2Jb\u0007c\u007fd'), 'a [2Jb c d');
  assert.equal(M.cleanText(undefined), '');
  assert.equal(M.safeName('plugin:name.v1/x-y'), 'plugin:name.v1/x-y');
  assert.equal(M.safeName('bad name'), null);
  assert.equal(M.safeName('-x'), null);
  assert.equal(M.safeName(5), null);
});

test('a pick is inserted or copied by the entry and where it goes', () => {
  assert.deepEqual(M.insertionFor(clear), { mode: 'insert', text: '/clear ' });
  assert.deepEqual(M.insertionFor(clear, { target: 'terminal' }), { mode: 'copy', text: '/clear ' });
  assert.equal(M.insertionFor(key), null);
  assert.equal(M.insertionFor(undefined), null);
  assert.deepEqual(M.insertionFor(cliCmd), { mode: 'copy', text: 'claude mcp list --json' });
  assert.deepEqual(M.insertionFor(cliCmd, { target: 'terminal' }), { mode: 'insert', text: 'claude mcp list ' });
  assert.deepEqual(M.insertionFor(flag, { target: 'terminal' }), { mode: 'insert', text: '--model ' });
  assert.deepEqual(M.insertionFor(e({ command: 'other tool', kind: 'cli' }), { target: 'terminal' }), { mode: 'copy', text: 'other tool' });
});

test('Run is offered for a prompt command with no argument, in an idle agent session', () => {
  assert.deepEqual(M.canRun(clear), { ok: true });
  assert.equal(M.canRun(undefined).ok, false);
  assert.equal(M.canRun(cliCmd).ok, false);
  assert.equal(M.canRun(clear, { target: 'terminal' }).ok, false);
  assert.equal(M.canRun(e({ command: '/add-dir', argsRequired: true, inputArgs: '<path>' })).reason, 'Needs <path>: insert it and add the rest.');
  assert.equal(M.canRun(e({ command: '/x', argsRequired: true })).reason, 'Needs an argument: insert it and add the rest.');
  assert.equal(M.canRun(clear, { state: 'attention' }).reason, 'The CLI is waiting for your answer.');
  assert.match(M.canRun(clear, { state: 'busy' }).reason, /^The CLI is working/);
  assert.match(M.canRun(clear, { state: 'subagent' }).reason, /^The CLI is working/);
  assert.equal(M.canRun(clear, { state: 'running' }).ok, true);
});

test('a flagged command asks first, with the reason of its first flag', () => {
  assert.equal(M.needsConfirm(clear), null);
  assert.equal(M.needsConfirm(undefined), null);
  assert.equal(M.needsConfirm(e({ command: '/exit', flags: ['opensMenu', 'endsSession'] })), 'Run /exit? It ends the session in this terminal.');
  assert.equal(M.needsConfirm(e({ command: '/login', flags: ['account'] })), 'Run /login? It signs you in or out.');
  assert.equal(M.needsConfirm(e({ command: '/init', flags: ['writesFiles'] })), 'Run /init? It writes files in the project or your setup.');
  assert.equal(M.needsConfirm(e({ command: '/clear', flags: ['replacesConversation'] })), 'Run /clear? It replaces the conversation on screen.');
});

test('the state of the session may add a line to a pick', () => {
  assert.match(M.stateNotice(clear, 'attention'), /waiting for your answer/);
  assert.equal(M.stateNotice(clear, 'busy'), 'Runs after the current turn.');
  assert.equal(M.stateNotice(e({ command: '/btw', flags: ['runsWhileBusy'] }), 'subagent'), 'Runs at once, while the CLI works.');
  assert.equal(M.stateNotice(cliCmd, 'busy'), null);
  assert.equal(M.stateNotice(undefined, 'busy'), null);
  assert.equal(M.stateNotice(clear, 'idle'), null);
});

test('a pick goes in front of a draft, or at the end of a shell line', () => {
  assert.equal(M.applyToDraft('/old some words', '/new '), '/new some words');
  assert.equal(M.applyToDraft('$old', '$new '), '$new ');
  assert.equal(M.applyToDraft('/', '/new '), '/new ');
  assert.equal(M.applyToDraft('/etc/hosts is wrong', '/new '), '/new /etc/hosts is wrong');
  assert.equal(M.applyToDraft('$HOME/x is gone', '/new '), '/new $HOME/x is gone');
  assert.equal(M.applyToDraft('plain text', '/x '), '/x plain text');
  assert.equal(M.applyToDraft(undefined, '/x '), '/x ');
  assert.equal(M.appendToLine('', '--model '), '--model ');
  assert.equal(M.appendToLine(undefined, 'ls'), 'ls');
  assert.equal(M.appendToLine('claude ', '--model'), 'claude --model');
  assert.equal(M.appendToLine('claude', '--model'), 'claude --model');
});

test('versions are compared part by part, and an unreadable one is unknown', () => {
  assert.equal(M.versionAtLeast('2.1.0', '2.0.9'), true);
  assert.equal(M.versionAtLeast('2.0.0', '2.0.0'), true);
  assert.equal(M.versionAtLeast('v1.9.9-beta', '2.0.0'), false);
  assert.equal(M.versionAtLeast('1.2.3', '1.3.0'), false);
  assert.equal(M.versionAtLeast(null, '1.0.0'), null);
  assert.equal(M.versionAtLeast('1.0.0', 'x'), null);
  assert.equal(M.availability(clear, null), 'ok');
  assert.equal(M.availability(undefined, '1.0.0'), 'ok');
  assert.equal(M.availability(e({ requires: '2.0.0' }), '1.0.0'), 'newer');
  assert.equal(M.availability(e({ requires: '2.0.0' }), '2.0.1'), 'ok');
  assert.equal(M.availability(e({ requires: '2.0.0' }), 'unknown'), 'unknown');
});

test('the badges of an entry say where it comes from and what it does', () => {
  assert.deepEqual(M.badgesOf(undefined), []);
  assert.deepEqual(M.badgesOf(clear), []);
  assert.deepEqual(M.badgesOf(e({ bundled: 'skill' })), [{ id: 'bundled', label: 'Bundled skill' }]);
  assert.deepEqual(M.badgesOf(e({ bundled: 'workflow', flags: ['runsTask'] })), [{ id: 'bundled', label: 'Workflow' }]);
  assert.deepEqual(M.badgesOf(review), [{ id: 'source', label: 'User: my-plugin' }]);
  assert.deepEqual(M.badgesOf(e({ source: 'project' })), [{ id: 'source', label: 'Project' }]);
  const flags = M.badgesOf(e({ flags: ['endsSession', 'replacesConversation', 'account', 'writesFiles', 'opensMenu', 'runsTask'] }));
  assert.deepEqual(
    flags.map((b) => [b.id, b.label]),
    [
      ['danger', 'Ends the session'],
      ['danger', 'New conversation'],
      ['danger', 'Account'],
      ['danger', 'Writes files'],
      ['menu', 'Opens a menu'],
      ['task', 'Runs a task'],
    ],
  );
  assert.deepEqual(M.badgesOf(e({ requires: '2.0.0' }), '1.0.0'), [{ id: 'newer', label: 'Needs v2.0.0' }]);
  assert.deepEqual(M.badgesOf(e({ requires: '2.0.0' }), '2.0.0'), [{ id: 'requires', label: 'Since v2.0.0' }]);
});

test('a CLI has its name for people, or its own id, or CLI', () => {
  assert.equal(M.cliLabel('claude'), 'Claude Code');
  assert.equal(M.cliLabel('codex'), 'Codex');
  assert.equal(M.cliLabel('mytool'), 'mytool');
  assert.equal(M.cliLabel(''), 'CLI');
});
