// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The actions of the agents (src/main/agents/agent-actions.ts): their order and the shortcuts they may take.
const test = require('node:test');
const assert = require('node:assert/strict');
const paths = require('../testing/paths');
const { agentWorld } = require('./helpers/agent-knowledge-world');

const { AgentActionBook } = require(paths.file('src/main/agents/agent-actions.ts'));
const { bindingsFor } = require(paths.file('src/common/shortcuts/commands.ts'));

const KEYS = 'Cmd+Ctrl+Alt+Shift+KeyY';
const input = (name, more = {}) => ({ name, prompt: 'Review {{selection}}', ...more });

function setup(changes = {}) {
  const world = agentWorld();
  const book = new AgentActionBook({ db: world.db, newId: world.newId, mac: true, shortcutChanges: () => changes });
  return { ...world, book };
}
const names = (actions) => actions.map((one) => one.name);

test('a new action is the last of its agent and opens a question; a change keeps what is left out', () => {
  const { book } = setup();
  const a = book.save('p', input('  One\nline  '));
  const b = book.save('p', input('Two', { opens: 'session', shortcut: KEYS }));
  book.save('q', input('Other'));
  assert.deepEqual([a.name, a.opens, a.shortcut, a.sortOrder, b.sortOrder], ['One line', 'ask', '', 0, 1]);
  const changed = book.save('p', { id: b.id, name: 'Deux', prompt: 'p' });
  assert.deepEqual([changed.opens, changed.shortcut, changed.sortOrder], ['session', KEYS, 1]);
  assert.deepEqual(names(book.list('p')), ['One line', 'Deux']);
  assert.equal(book.list(null).length, 3);
});

test('an action of another agent is not changed, and what is no action is refused', () => {
  const { book } = setup();
  const theirs = book.save('q', input('Theirs'));
  assert.throws(() => book.save('p', input('Mine', { id: theirs.id })), /There is no such action/);
  assert.throws(() => book.get('none'), /There is no such action/);
  assert.throws(() => book.save('p', input('')), /name of an action is empty/);
  assert.throws(() => book.save('p', input('x'.repeat(61))), /too long/);
  assert.throws(() => book.save('p', { name: 'n', prompt: 5 }), /must be a text/);
  assert.throws(() => book.save('p', input('n', { opens: 'window' })), /opens a question or a session/);
  assert.equal(book.get(theirs.id).name, 'Theirs');
});

test('a shortcut is refused when it is no keys, is reserved, or is held by a command or another action', () => {
  const { book } = setup();
  const [taken] = bindingsFor({}, true).keys();
  const save = (shortcut) => book.save('p', input('n', { shortcut }));
  assert.throws(() => save(12), /not a combination of keys/);
  assert.throws(() => save('Shift+Cmd+KeyA'), /not a combination/);
  assert.throws(() => save('KeyA'), /writes|Hold/);
  assert.throws(() => save(taken), /A command of Axiboard|already does something/);
  book.save('q', input('first', { shortcut: KEYS }));
  assert.throws(() => save(KEYS), /Another action has these keys/);
  const second = book.save('p', input('second'));
  assert.throws(() => book.save('p', { id: second.id, name: 'second', prompt: 'p', shortcut: KEYS }), /Another action has these keys/);
});

test('a command the user gave the keys holds them, and an action that had them first keeps them', () => {
  const changes = {};
  const { book } = setup(changes);
  const kept = book.save('p', input('kept', { shortcut: KEYS }));
  const [command] = bindingsFor({}, true).values();
  changes[command] = KEYS;
  assert.equal(book.save('p', { id: kept.id, name: 'renamed', prompt: 'p', shortcut: KEYS }).shortcut, KEYS);
  assert.equal(book.save('p', { id: kept.id, name: 'renamed', prompt: 'p', shortcut: '' }).shortcut, '');
  assert.throws(() => book.save('p', { id: kept.id, name: 'renamed', prompt: 'p', shortcut: KEYS }), /A command of Axiboard has these keys/);
});

test('an action moves within its agent only, and a removed one is gone', () => {
  const { book } = setup();
  const [a, , c] = ['a', 'b', 'c'].map((name) => book.save('p', input(name)));
  const other = book.save('q', input('z'));
  book.move(c.id, 0);
  assert.deepEqual(names(book.list('p')), ['c', 'a', 'b']);
  book.move(c.id, 99);
  assert.deepEqual(names(book.list('p')), ['a', 'b', 'c']);
  assert.equal(book.get(other.id).sortOrder, 0);
  book.remove(a.id);
  assert.deepEqual(names(book.list('p')), ['b', 'c']);
  assert.throws(() => book.move(a.id, 0), /There is no such action/);
});

test('it says whether an action may have some keys, so an agent that comes back can do without them', () => {
  const { book } = setup();
  const [taken] = bindingsFor({}, true).keys();
  assert.equal(book.isFree(''), true);
  assert.equal(book.isFree(KEYS), true);
  book.save('p', input('n', { shortcut: KEYS }));
  for (const keys of [KEYS, taken, 'KeyA', 'not keys']) assert.equal(book.isFree(keys), false, keys);
});
