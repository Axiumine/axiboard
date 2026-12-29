// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { CommandCatalog, CommandDoc } from '@axiboard/shared/command-catalog-model';
import { catalogShown, commandActions, commandDetail, commandQuestion, commandRows, emptyCatalog, type CatalogNow } from '../../../src/views/agent-setup/catalog-model';

const doc = (over: Partial<CommandDoc> & Pick<CommandDoc, 'id' | 'command'>): CommandDoc => ({ cli: 'claude', kind: 'slash', name: over.command.replace('/', ''), description: 'Does it.', source: 'official-docs', ...over });
const clear = doc({ id: 'clear', command: '/clear', aliases: ['reset'], flags: ['replacesConversation', 'opensMenu'], outputBehavior: 'Starts over.', group: 'General', example: '/clear now' });
const mine = doc({ id: 'mine', command: '/mine', kind: 'skill', source: 'user', inputArgs: '<path>', argsRequired: true, acceptedValues: ['a', 'b'] });
const idle = doc({ id: 'idle', command: '/idle', kind: 'skill', source: 'user', aliases: ['rest'] });
const key = doc({ id: 'key', command: 'Ctrl+C', kind: 'shortcut' });
const flag = doc({ id: 'flag', command: '--model', kind: 'flag' });
const catalog: CommandCatalog = { cli: 'claude', target: 'agent', version: {}, docs: { origin: 'bundled' }, entries: [clear, mine, idle, key, flag] };
const usage = { mine: { used: { count: 2 } }, idle: { used: { count: 0 } } };
const now: CatalogNow = { catalog, state: 'idle', usage, now: 0 };
const ids = (entries: readonly CommandDoc[]): string[] => entries.map(({ id }) => id);

test('the tab shown, the search and the Not used filter', () => {
  const look = { query: '', chosenTab: null, unused: false };
  assert.deepEqual(ids(catalogShown(catalog, look, null).entries), ['clear']);
  assert.deepEqual(ids(catalogShown(catalog, { ...look, chosenTab: 'custom', unused: true }, usage).entries), ['idle']);
  assert.equal(catalogShown(catalog, { ...look, chosenTab: 'custom' }, usage).counted, true);
  assert.deepEqual(ids(catalogShown(catalog, { ...look, query: 'mine' }, usage).entries), ['mine']);
  assert.deepEqual(catalogShown(null, look, null), { tabs: [], tab: null, counted: false, entries: [] });
});

test('what an empty list says', () => {
  assert.equal(emptyCatalog(catalog), 'Nothing matches.');
  assert.equal(emptyCatalog(null), 'No commands for this session.');
});

test('a row has the command, its badges, its use and what it does', () => {
  assert.deepEqual(commandRows([clear, mine], now), [
    { id: 'clear', title: '/clear', detail: 'New conversation · Does it.' },
    { id: 'mine', title: '/mine <path>', detail: 'User · Used 2 times · Does it.' },
  ]);
  assert.equal(commandRows([mine], { ...now, usage: null })[0]?.detail, 'User · Does it.');
});

test('what an entry says', () => {
  assert.deepEqual(commandDetail(clear, { ...now, state: 'attention' }), ['Does it.', 'Opens a menu', 'Starts over.', 'Also: /reset', 'Example: /clear now', 'General', 'The CLI is waiting for your answer: what you insert goes to its question.']);
  assert.deepEqual(commandDetail(idle, now), ['Does it.', 'Also: rest', 'Not used']);
  assert.deepEqual(commandDetail(mine, now), ['Does it.', 'Values: a, b', 'Used 2 times']);
});

test('what can be done with an entry', () => {
  const said = (entry: CommandDoc, context = now) => commandActions(entry, context).map(({ label, disabled }) => [label, disabled]);
  assert.deepEqual(said(key), []);
  assert.deepEqual(said(flag), [['Copy', undefined]]);
  assert.deepEqual(said(clear), [
    ['Insert', undefined],
    ['Run', undefined],
  ]);
  assert.deepEqual(said(mine)[1], ['Run', 'Needs <path>: insert it and add the rest.']);
  assert.deepEqual(said(flag, { ...now, catalog: { ...catalog, target: 'terminal' } }), [['Insert', undefined]]);
});

test('what is asked first', () => {
  assert.equal(commandQuestion(clear, 'run', 'idle')?.title, 'Run /clear? It replaces the conversation on screen.');
  assert.equal(commandQuestion(mine, 'run', 'idle'), null);
  assert.equal(commandQuestion(mine, 'insert', 'attention')?.yes, 'Insert');
  assert.equal(commandQuestion(mine, 'insert', 'idle'), null);
  assert.equal(commandQuestion(flag, 'copy', 'attention'), null);
});
