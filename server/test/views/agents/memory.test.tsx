// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The memory of an agent: what a session proposes is read before it is decided, and each change asks the computer.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { memoryRow, memoryText, proposalsFirst, proposalText } from '../../../src/views/agents/memory-model';
import { answer, notice, titleOfDialog } from '../screen';
import { agent, engine, memory, open, project, row, store, type Computer } from './fixtures';

const old = memory({ id: 'm1', text: 'Old words' });
const change = memory({ id: 'm2', text: 'New words', state: 'proposed', replaces: 'm1', by: 'session', evidence: ['src/a.ts', 'quote: said so'] });

test('proposals come first, then the pinned ones, and say what they ask', () => {
  const pinned = memory({ id: 'm3', pinned: true });
  assert.deepEqual(
    proposalsFirst([old, pinned, change]).map((one) => one.id),
    ['m2', 'm3', 'm1'],
  );
  assert.equal(proposalText(old, [old]), 'Old words');
  assert.equal(proposalText(change, [old, change]), 'Change "Old words" to "New words"');
  assert.equal(proposalText({ ...change, removes: true }, [old]), 'Remove: Old words');
  assert.equal(memoryText(old, [old]), 'Old words');
  assert.equal(memoryText(change, [old]), 'Change "Old words" to "New words"\n\nFrom:\n- src/a.ts\n- quote: said so');
});

test('a row says where the entry holds, who wrote it and why it is stale', () => {
  const names = new Map([['p1', 'Fernwood Shop']]);
  assert.equal(memoryRow(old, [], names).detail, 'fact · Everywhere');
  assert.equal(memoryRow(memory({ projectId: 'p1', stale: true, staleReason: 'file not found: a' }), [], names).detail, 'fact · Fernwood Shop · stale: file not found: a');
  assert.equal(memoryRow(memory({ projectId: 'gone', by: 'learn' }), [], names).detail, 'fact · a project · by learn');
  assert.equal(memoryRow(memory({ repository: 'key' }), [], names).detail, 'fact · a repository');
  assert.equal(memoryRow(memory({ pinned: true }), [], names).mark, '★');
  assert.equal(memoryRow(memory({ stale: true }), [], names).tone, 'warning');
  assert.equal(memoryRow(change, [old], names).mark, '?');
});

async function tab(entries: ReturnType<typeof memory>[], over: Computer = {}, projects = [project(), project({ id: 'p9', name: 'Over', status: 'done' })]) {
  const link = engine(
    { 'get-agent-profile': agent(), 'get-agent-profiles': [row()], 'get-agent-actions': [], 'get-agent-sessions': { rows: [], total: 0 }, 'get-agent-memory': { entries, used: 40, budget: 6000 }, 'add-agent-memory': {}, 'change-agent-memory': {}, 'decide-agent-memory': {}, 'remove-agent-memory': {}, ...over },
    store(projects),
  );
  const screen = await open('agents.page', { focusOn: { id: 'a1' } }, link);
  await screen.press('3');
  return { link, screen };
}

test('a proposal is read before it is accepted or rejected', async () => {
  const { screen, link } = await tab([old, change]);
  assert.match(await screen.frame(), /40 of 6000 characters are given to a new session/);
  assert.ok(!screen.hints().some((hint) => hint.keys === 'a'));
  await screen.press('return');
  const frame = await screen.frame();
  assert.match(frame, /Proposed: not used until you accept it/);
  assert.match(frame, /Change "Old words" to "New words"/);
  await screen.press('escape');
  assert.equal(link.callsOf('decide-agent-memory').length, 0);
  await screen.press('return', 'a');
  assert.match(await screen.frame(), /Accept this memory\? Enter allows it/);
  assert.equal(link.callsOf('decide-agent-memory').length, 0);
  await screen.press('return');
  await screen.press('return', 'r');
  assert.deepEqual(link.callsOf('decide-agent-memory'), [
    ['m2', true],
    ['m2', false],
  ]);
});

test('a refusal of the computer is said and the proposal is no longer on screen as decided', async () => {
  const { screen } = await tab([change, old], { 'decide-agent-memory': { error: 'The budget is full' } });
  await screen.press('return', 'a', 'return');
  assert.equal(notice(screen), 'The budget is full');
});

test('an entry in use is read with no way to decide it, edited, pinned and deleted', async () => {
  const { screen, link } = await tab([old, memory({ id: 'm3', text: 'Pinned one', pinned: true })]);
  await screen.press('down', 'return');
  assert.match(await screen.frame(), /Old words/);
  assert.ok(!screen.hints().some((hint) => hint.keys === 'a'));
  await screen.press('escape', 'down', 'p');
  assert.deepEqual(link.callsOf('change-agent-memory'), [['m1', { pinned: true }]]);
  for (const typed of [null, '  ', 'Old words', ' Better ']) {
    await screen.press('down', 'e');
    await answer(screen, typed);
  }
  assert.deepEqual(link.callsOf('change-agent-memory').at(-1), ['m1', { text: 'Better' }]);
  assert.equal(link.callsOf('change-agent-memory').length, 2);
  await screen.press('down', 'delete');
  assert.equal(titleOfDialog(screen), 'Delete this memory?');
  await answer(screen, false);
  assert.equal(link.callsOf('remove-agent-memory').length, 0);
  await screen.press('delete');
  await answer(screen, true);
  assert.deepEqual(link.callsOf('remove-agent-memory'), [['m1']]);
});

test('a new memory asks for its words, its kind and where it holds; leaving at any step writes nothing', async () => {
  const { screen, link } = await tab([]);
  assert.match(await screen.frame(), /No memories\. n writes one\./);
  for (const script of [[null], ['  '], ['Words', null], ['Words', 'fact', null]]) {
    await screen.press('n');
    for (const step of script) await answer(screen, step);
  }
  assert.equal(link.callsOf('add-agent-memory').length, 0);
  await screen.press('n');
  await answer(screen, ' Words ');
  await answer(screen, 'lesson');
  const [asked] = screen.hosts.dialogs.asked.get();
  assert.deepEqual(asked?.kind === 'pick' && asked.choices.map((one) => one.title), ['Everywhere', 'Fernwood Shop']);
  await answer(screen, '');
  await screen.press('n');
  await answer(screen, 'Here');
  await answer(screen, 'preference');
  await answer(screen, 'p1');
  assert.deepEqual(link.callsOf('add-agent-memory'), [
    ['a1', { text: 'Words', kind: 'lesson', projectId: null }],
    ['a1', { text: 'Here', kind: 'preference', projectId: 'p1' }],
  ]);
});
