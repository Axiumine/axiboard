// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The memory of an agent: what a session proposes is read before it is decided, each field is written in a form, what no
// longer holds is verified, and an entry moves to the repository only after a yes to the change shown.
import { memoryShown, ALL, EVERYWHERE } from '@axiboard/shared/agents-knowledge-memory';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { writtenIn } from '../../../src/views/agents/memory-form';
import { filterChoices, memoryItems, memoryRow, memoryText, proposalText } from '../../../src/views/agents/memory-model';
import { assertInOrder } from '../../support/in-order';
import { answer, notice, titleOfDialog } from '../screen';
import { at } from '../support/pick';
import { agent, engine, memory, open, project, row, store, type Computer } from './fixtures';

const old = memory({ id: 'm1', text: 'Old words' });
const change = memory({ id: 'm2', text: 'New words', state: 'proposed', replaces: 'm1', by: 'session', sourceSessionId: 's9', evidence: ['src/a.ts', 'quote: said so'] });
const names = { projects: new Map([['p1', 'Fernwood Shop']]), session: () => 'Fix the cart' };

test('proposals come first under their own words, then what is in use, the pinned first', () => {
  const pinned = memory({ id: 'm3', pinned: true });
  assert.deepEqual(
    memoryItems(memoryShown([old, pinned, change], ALL)).map((item) => item.id),
    ['proposed', 'm2', 'in-use', 'm3', 'm1'],
  );
  assert.deepEqual(memoryItems(memoryShown([], EVERYWHERE)), []);
});

test('a proposal says what it asks', () => {
  assert.equal(proposalText(old, [old]), 'Old words');
  assert.equal(proposalText(change, [old, change]), 'Change "Old words" to "New words"');
  assert.equal(proposalText({ ...change, removes: true }, [old]), 'Remove: Old words');
  assert.equal(proposalText({ ...change, removes: true }, []), 'Remove: New words');
});

test('a row says where the entry holds, where it came from and why it is stale', () => {
  assert.equal(memoryRow(old, [], names).detail, 'fact · Everywhere');
  assert.equal(memoryRow(memory({ projectId: 'p1', stale: true, staleReason: 'file not found: a' }), [], names).detail, 'fact · Fernwood Shop · stale: file not found: a');
  assert.equal(memoryRow(memory({ projectId: 'gone', by: 'learn' }), [], names).detail, 'fact · A project that is gone · drafted by Axiboard');
  assert.equal(memoryRow(memory({ repository: '/repos/shop', sourceSessionId: 's9' }), [], names).detail, 'fact · Repository shop · from Fix the cart');
  assert.equal(memoryRow(memory({ pinned: true }), [], names).mark, '★');
  assert.equal(memoryRow(memory({ stale: true }), [], names).tone, 'warning');
  assert.equal(memoryRow(change, [old], names).mark, '?');
});

test('the whole entry says where it is from, what it cites and what of it no longer holds', () => {
  const text = memoryText(memory({ pinned: true, stale: true, staleReason: 'gone', evidence: ['src/a.ts', 'quote: said so'] }), [], names);
  assertInOrder(text, '**No longer valid, gone: not given to sessions as a fact**', 'fact · Everywhere · from you', 'pinned', 'Cites:', '- `src/a.ts`', '- quote: said so');
  assert.ok(!memoryText(old, [], names).includes('Cites:'));
});

test('the list can be cut to the projects and repositories that have an entry', () => {
  const entries = [memory({ projectId: 'p1' }), memory({ projectId: 'gone' }), memory({ repository: '/repos/shop' })];
  assert.deepEqual(
    filterChoices(entries, names.projects).map((one) => one.title),
    ['All', 'Everywhere', 'Fernwood Shop', 'A project that is gone', 'Repository shop'],
  );
});

test('the fields of the form are read as the computer takes them', () => {
  const values = { text: ' Words ', cites: 'a.ts, , B', kind: 'lesson', scope: 'repository:/repos/shop', pinned: true };
  assert.deepEqual(writtenIn(values), { text: 'Words', kind: 'lesson', projectId: null, repository: '/repos/shop', pinned: true, evidence: ['a.ts', 'B'] });
  assert.deepEqual(writtenIn({ text: 'W', cites: '', kind: 'other', scope: 'p1', pinned: false }), { text: 'W', kind: 'fact', projectId: 'p1', repository: null, pinned: false, evidence: [] });
  assert.equal(writtenIn({ text: 'W', cites: '', kind: 'fact', scope: '', pinned: false }).projectId, null);
});

const move = {
  targets: [
    { file: '/work/fernwood/CLAUDE.md', label: 'Fernwood Shop · CLAUDE.md' },
    { file: '/work/fernwood/AGENTS.md', label: 'Fernwood Shop · AGENTS.md' },
  ],
  file: '/work/fernwood/CLAUDE.md',
  before: '# Shop\n',
  after: '# Shop\n\n- Old words\n',
};

async function tab(entries: ReturnType<typeof memory>[], over: Computer = {}, answers: Record<string, unknown> = {}) {
  const link = engine(
    {
      'get-agent-profile': agent(),
      'get-agent-profiles': [row()],
      'get-agent-actions': [],
      'get-agent-sessions': { rows: [], total: 0 },
      'get-agent-memory': { entries, used: 60, budget: 6000 },
      'add-agent-memory': {},
      'change-agent-memory': {},
      'decide-agent-memory': {},
      'remove-agent-memory': {},
      'check-agent-memory': { changed: 0 },
      'verify-agent-memory': { ok: true, stale: '' },
      'get-agent-repositories': [{ key: '/repos/shop', name: 'shop', projectIds: ['p1'] }],
      'get-agent-memory-move': move,
      'move-agent-memory': { ok: true },
      ...over,
    },
    { ...store([project(), project({ id: 'p9', name: 'Over', status: 'done' })]), ...answers },
  );
  const screen = await open('agents.page', { focusOn: { id: 'a1' } }, link);
  await screen.press('3');
  return { link, screen };
}

test('opening the memory looks at what it cites again, and says how full it is', async () => {
  const { screen, link } = await tab([old]);
  assertInOrder(await screen.frame(), '1% of 6,000 characters', 'Show: All', 'In use · given to every new session', 'Old words');
  assert.deepEqual(link.callsOf('check-agent-memory'), [['a1']]);
  const refused = await tab([], { 'check-agent-memory': { error: 'No database' } });
  assert.match(await refused.screen.frame(), /Nothing to remember here yet\. n writes an entry/);
});

test('a proposal is read before it is accepted or rejected', async () => {
  const { screen, link } = await tab([old, change]);
  assert.match(await screen.frame(), /Proposed by its sessions · nothing is used until you accept it/);
  assert.ok(!screen.hints().some((hint) => hint.keys === 'a'));
  await screen.press('return');
  assertInOrder(await screen.frame(), 'Proposed: not used until you accept it', 'Change "Old words" to "New words"', 'from a session', 'src/a.ts');
  await screen.press('escape');
  assert.equal(link.callsOf('decide-agent-memory').length, 0);
  await screen.press('return', 'a');
  assert.equal(titleOfDialog(screen), 'Accept this proposal?');
  await answer(screen, false);
  assert.equal(link.callsOf('decide-agent-memory').length, 0);
  assert.match(await screen.frame(), /Proposed: not used until you accept it/);
  await screen.press('a');
  await answer(screen, true);
  await screen.press('return', 'r');
  assert.equal(titleOfDialog(screen), 'Reject this proposal?');
  await answer(screen, true);
  assert.deepEqual(link.callsOf('decide-agent-memory'), [
    ['m2', true],
    ['m2', false],
  ]);
});

test('a refusal of the computer is said', async () => {
  const { screen } = await tab([change, old], { 'decide-agent-memory': { error: 'The budget is full' } });
  await screen.press('return', 'a');
  await answer(screen, true);
  assert.equal(notice(screen), 'The budget is full');
});

test('a proposal is changed before it is accepted; one that removes an entry is only decided', async () => {
  const added = memory({ id: 'm4', state: 'proposed', text: 'Proposed words', sourceSessionId: 's9' });
  const { screen, link } = await tab([added]);
  await screen.press('e');
  assert.match(await screen.frame(), /Edit memory/);
  await screen.press('ctrl+s');
  assert.deepEqual(at(link.callsOf('change-agent-memory'), 0), ['m4', { text: 'Proposed words', kind: 'fact', projectId: null, repository: null, pinned: false, evidence: [] }]);
  await screen.press('return', 'e');
  assert.match(await screen.frame(), /Edit memory/);
  await screen.press('escape');
  const removal = await tab([old, { ...change, removes: true }]);
  assert.ok(!removal.screen.hints().some((hint) => hint.keys === 'e'));
  await removal.screen.press('return');
  assert.ok(!removal.screen.hints().some((hint) => hint.keys === 'e'));
});

test('a session a proposal came from is named and opened, from the list and from what is read', async () => {
  const folders = { 'get-projects': [{ folder: 'f', projectPath: '/w', sessions: [{ sessionId: 's9', projectPath: '/w', name: 'Fix the cart' }] }] };
  const added = memory({ id: 'm4', state: 'proposed', sourceSessionId: 's9' });
  const { screen } = await tab([added], {}, folders);
  assert.match(await screen.frame(), /from Fix the cart/);
  await screen.press('w');
  assert.deepEqual(screen.place(), { viewId: 'sessions.chat', target: { sessionId: 's9' } });
  const read = await tab([added], {}, { ...folders, 'get-session-states': [{ sessionId: 's9', busy: true }] });
  await read.screen.press('return', 'w');
  assert.equal(read.screen.place().viewId, 'terminal.live');
});

test('an entry in use is read, pinned and deleted after a yes', async () => {
  const { screen, link } = await tab([old, memory({ id: 'm3', text: 'Pinned one', pinned: true })]);
  await screen.press('down', 'return');
  assert.match(await screen.frame(), /Old words/);
  assert.ok(!screen.hints().some((hint) => hint.keys === 'a'));
  await screen.press('escape', 'p');
  assert.deepEqual(link.callsOf('change-agent-memory'), [['m1', { pinned: true }]]);
  await screen.press('delete');
  assert.equal(titleOfDialog(screen), 'Delete this memory?');
  await answer(screen, false);
  assert.equal(link.callsOf('remove-agent-memory').length, 0);
  await screen.press('delete');
  await answer(screen, true);
  assert.deepEqual(link.callsOf('remove-agent-memory'), [['m1']]);
});

test('an entry that no longer holds is verified, and kept anyway only after a yes', async () => {
  const stale = memory({ id: 'm1', stale: true, staleReason: 'file not found: a' });
  const holds = await tab([stale]);
  await holds.screen.press('v');
  assert.equal(notice(holds.screen), 'It holds again');
  const { screen, link } = await tab([stale], { 'verify-agent-memory': { ok: true, stale: 'file not found: a' } });
  await screen.press('v');
  assert.equal(titleOfDialog(screen), 'Still not valid');
  await answer(screen, false);
  assert.deepEqual(link.callsOf('verify-agent-memory'), [['m1', false]]);
  await screen.press('v');
  await answer(screen, true);
  assert.deepEqual(link.callsOf('verify-agent-memory').slice(1), [
    ['m1', false],
    ['m1', true],
  ]);
});

test('a new entry is written with every field, and refused without words or with too much cited', async () => {
  const { screen, link } = await tab([]);
  await screen.press('n');
  assert.match(await screen.frame(), /New memory/);
  await screen.press('ctrl+s');
  assert.equal(notice(screen), 'Write what to remember.');
  await screen.type('Words');
  await screen.press('tab');
  await screen.type('a,b,c,d,e,f,g,h,i');
  await screen.press('ctrl+s');
  assert.equal(notice(screen), 'It cites at most 8 files and symbols.');
  await screen.press(...Array.from({ length: 16 }, () => 'backspace'));
  await screen.press('tab', 'right', 'tab', 'right', 'tab', 'space', 'ctrl+s');
  assert.deepEqual(link.callsOf('add-agent-memory'), [['a1', { text: 'Words', kind: 'preference', projectId: 'p1', repository: null, pinned: true, evidence: ['a'] }]]);
  assert.match(await screen.frame(), /Nothing to remember here yet/);
});

test('what was typed of an entry is not left without asking, and a refused one stays', async () => {
  const { screen, link } = await tab([], { 'add-agent-memory': { error: 'Too long' } });
  await screen.press('n');
  await screen.type('Words');
  await screen.press('ctrl+s');
  assert.equal(notice(screen), 'Too long');
  assert.match(await screen.frame(), /New memory/);
  await screen.press('escape');
  await answer(screen, false);
  assert.match(await screen.frame(), /New memory/);
  await screen.press('escape');
  await answer(screen, true);
  assert.match(await screen.frame(), /Nothing to remember here yet/);
  assert.equal(link.callsOf('add-agent-memory').length, 1);
});

test('the scope of an entry offers the repositories and its own even when nothing else has it', async () => {
  const gone = memory({ id: 'm1', projectId: 'zz' });
  const kept = memory({ id: 'm2', repository: '/repos/other', updatedAt: '2026-11-01T00:00:00Z' });
  const over = memory({ id: 'm3', projectId: 'p9', updatedAt: '2026-10-01T00:00:00Z' });
  const { screen } = await tab([gone, kept, over]);
  await screen.press('e');
  assert.match(await screen.frame(), /‹ A project that is gone ›/);
  await screen.press('escape', 'down', 'e');
  assert.match(await screen.frame(), /‹ Repository other ›/);
  await screen.press('escape', 'down', 'e');
  assert.match(await screen.frame(), /‹ Over ›/);
});

test('f cuts the list to one place, and back to all when nothing of it is left', async () => {
  const { screen, link } = await tab([old, memory({ id: 'm5', text: 'Of the shop', projectId: 'p1' })]);
  await screen.press('f');
  assert.equal(titleOfDialog(screen), 'Show');
  await answer(screen, null);
  await screen.press('f');
  await answer(screen, 'p1');
  const frame = await screen.frame();
  assert.match(frame, /Show: Fernwood Shop/);
  assert.ok(!frame.includes('Old words'));
  link.answer('get-agent-memory', { entries: [old], used: 10, budget: 6000 });
  await screen.run(() => link.emit('agent-profiles-changed'));
  assertInOrder(await screen.frame(), 'Show: All', 'Old words');
});

test('an entry is moved to a file picked, after a yes to the change shown', async () => {
  const { screen, link } = await tab([old]);
  await screen.press('m');
  assertInOrder(await screen.frame(), 'Move to the repository · File: Fernwood Shop · CLAUDE.md', 'Everyone who works in the folder reads it.', '- Old words');
  await screen.press('t');
  assert.equal(titleOfDialog(screen), 'Which file?');
  await answer(screen, null);
  await screen.press('t');
  await answer(screen, '/work/fernwood/AGENTS.md');
  assert.deepEqual(link.callsOf('get-agent-memory-move'), [
    ['m1', null],
    ['m1', '/work/fernwood/AGENTS.md'],
  ]);
  await screen.press('return');
  const [asked] = screen.hosts.dialogs.asked.get();
  assert.match(asked?.kind === 'confirm' ? asked.text : '', /CLAUDE\.md[^]*\+- Old words/);
  await answer(screen, false);
  assert.equal(link.callsOf('move-agent-memory').length, 0);
  await screen.press('return');
  await answer(screen, true);
  assert.deepEqual(link.callsOf('move-agent-memory'), [['m1', '/work/fernwood/CLAUDE.md', '# Shop\n']]);
  assert.match(await screen.frame(), /Show: All/);
});

test('a refused move stays on its change, and one with no file to take it writes nothing', async () => {
  const refused = await tab([old], { 'move-agent-memory': { error: 'The file changed' } });
  await refused.screen.press('m', 'return');
  await answer(refused.screen, true);
  assert.equal(notice(refused.screen), 'The file changed');
  assert.match(await refused.screen.frame(), /Move to the repository/);
  await refused.screen.press('escape');
  assert.match(await refused.screen.frame(), /Show: All/);
  const nowhere = await tab([old], { 'get-agent-memory-move': { targets: [], file: '', before: '', after: '' } });
  await nowhere.screen.press('m');
  assert.match(await nowhere.screen.frame(), /File: none/);
  assert.ok(!nowhere.screen.hints().some((hint) => hint.keys === 'return'));
});

test('an entry that goes while it is read says so', async () => {
  const { screen, link } = await tab([old]);
  await screen.press('return');
  link.answer('get-agent-memory', { entries: [], used: 0, budget: 6000 });
  await screen.run(() => link.emit('agent-profiles-changed'));
  assert.match(await screen.frame(), /That memory is no longer there/);
  await screen.press('escape');
  assert.match(await screen.frame(), /Nothing to remember here yet/);
});

test('l drafts memories from a session and t tidies them up, where the engine can', async () => {
  const { screen } = await tab([old]);
  await screen.press('l');
  assert.deepEqual(screen.place(), { viewId: 'agents.learn', target: { focusOn: { mode: 'session', profileId: 'a1' } } });
  const tidy = await tab([old]);
  await tidy.screen.press('t');
  assert.deepEqual(tidy.screen.place().target, { focusOn: { mode: 'tidy', profileId: 'a1' } });
  const without = engine({ 'get-agent-profile': agent(), 'get-agent-profiles': [row()], 'get-agent-memory': { entries: [], used: 0, budget: 6000 } }, {}, { missing: ['prepare-agent-learn'] });
  const none = await open('agents.page', { focusOn: { id: 'a1', tab: 'memory' } }, without);
  assert.match(await none.frame(), /Nothing to remember here yet/);
  assert.ok(!none.hints().some((hint) => hint.keys === 'l' || hint.keys === 't'));
});

test('/ finds an entry by its words, and escape shows them all again', async () => {
  const { screen } = await tab([old, memory({ id: 'm5', text: 'Of the shop' })]);
  await screen.press('/');
  await screen.type('shop');
  const found = await screen.frame();
  assert.match(found, /Of the shop/);
  assert.ok(!found.includes('Old words'));
  await screen.press('escape');
  assert.match(await screen.frame(), /Old words/);
});
