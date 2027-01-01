// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Settings › Agents & Squads on every device (shared/src/agents-squads-text.ts): what the lists show and find, who can
// join the squad being written, and the words of the questions and of an import.
const test = require('node:test');
const assert = require('node:assert/strict');
const T = require('../shared/src/agents-squads-text.ts');

const catalog = {
  areas: [
    { id: 'code', name: 'Code' },
    { id: 'money', name: 'Money' },
  ],
  agents: [
    { id: 'debugger', name: 'Debugger', role: 'Finds why', area: 'code' },
    { id: 'tester', name: 'Tester', role: 'Tries it', area: 'code' },
    { id: 'economist', name: 'Economist', role: 'Reads markets', area: 'money' },
  ],
};
const row = (id, more = {}) => ({ id, slug: id, name: id, role: '', status: 'active', approved: true, callable: true, catalogId: null, ...more });
const member = (slug, more = {}) => ({ agent: slug, part: '', slug, name: slug, role: '', problem: '', ...more });
const squad = (id, more = {}) => ({ id, name: id, purpose: 'Works', how: '', origin: 'default', members: [member('debugger'), member('tester')], sessions: 2, usedBy: [], problem: '', ...more });
const inner = ({ id }) => ({ squad: id, part: '', slug: id, name: id, role: 'Works', problem: '' });

const ONE = squad('one');
const TWO = squad('two', { usedBy: ['Outer'] });
const OUTER = squad('outer', { members: [inner(TWO), member('economist')], sessions: 4 });

test('a squad in a list: whose it is, how big it is, what is wrong with it', () => {
  assert.deepEqual(['default', 'changed', 'own'].map(T.squadMark), ['Axiboard', 'Changed', 'Yours']);
  assert.equal(T.squadLine(OUTER), '2 members · 4 sessions at most');
  assert.equal(T.squadLine({ members: [member('debugger')], sessions: 1 }), '1 member · 1 sessions at most');
  assert.deepEqual(T.squadProblems(ONE), []);
  assert.deepEqual(T.squadProblems({ problem: 'Its name is taken.', members: [member('debugger', { problem: 'It is archived.' }), member('tester')] }), ['Its name is taken.', 'debugger: It is archived.']);
});

test('the search of the squads finds them by name, purpose and members, whatever the order of the words', () => {
  const found = (query) => T.matchingSquads([ONE, TWO, OUTER], query).map(({ id }) => id);
  assert.deepEqual(found(''), ['one', 'two', 'outer']);
  assert.deepEqual(found('  ECONOMIST works '), ['outer']);
  assert.deepEqual(found('nothing'), []);
});

test('what is written of a squad starts from it, and what is saved has no more than a squad keeps', () => {
  assert.deepEqual(T.draftOfSquad(null), { name: '', purpose: '', how: '', members: [] });
  const draft = T.draftOfSquad(OUTER);
  assert.deepEqual(T.fieldsOfDraft({ ...draft, how: 'In turn.' }), {
    name: 'outer',
    purpose: 'Works',
    how: 'In turn.',
    members: [
      { squad: 'two', part: '' },
      { agent: 'economist', part: '' },
    ],
  });
  assert.deepEqual(draft.members.map(T.memberId), ['two', 'economist']);
});

test('a member moves one place, never past an end', () => {
  const members = ['a', 'b', 'c'].map((id) => member(id));
  const moved = (index, by) => T.movedMember(members, index, by).map(({ slug }) => slug);
  assert.deepEqual(
    [moved(0, 1), moved(2, -1), moved(0, -1), moved(2, 1), moved(5, 1)],
    [
      ['b', 'a', 'c'],
      ['a', 'c', 'b'],
      ['a', 'b', 'c'],
      ['a', 'b', 'c'],
      ['a', 'b', 'c'],
    ],
  );
});

test('who can join: squads of agents only, the user’s agents and those of the catalog, each once and as the user has it', () => {
  const rows = [row('p1', { slug: 'mine', name: 'Mine', callable: false }), row('p2', { slug: 'debugger', name: 'My debugger', catalogId: 'debugger' }), row('p3', { catalogId: 'economist', status: 'archived' }), row('p4', { status: 'archived' }), row('p5', { slug: 'tester' })];
  const groups = (edited, draft = T.draftOfSquad(edited)) => T.memberGroups({ catalog, rows, squads: [ONE, TWO, OUTER] }, edited, draft).map(({ name, members }) => [name, members.map(({ slug }) => slug)]);
  assert.deepEqual(groups(null), [
    ['Squads', ['one', 'two']],
    ['Made by you', ['mine', 'tester']],
    ['Code', ['debugger']],
  ]);
  assert.deepEqual(groups(ONE), [
    ['Squads', ['two']],
    ['Made by you', ['mine']],
  ]);
  assert.deepEqual(groups(TWO, T.draftOfSquad(null))[0][0], 'Made by you', 'a squad that is in another can have none');
  const [, own, code] = T.memberGroups({ catalog, rows, squads: [ONE] }, null, T.draftOfSquad(null));
  assert.deepEqual([own.members[0].agent, own.members[0].problem, code.members[0].agent, code.members[0].name], ['p1', 'You do not let sessions call it.', 'p2', 'My debugger']);
  const ready = T.memberGroups({ catalog, rows: [], squads: [] }, null, T.draftOfSquad(null));
  const found = (query) => T.matchingMembers(ready, query).map(({ name, members }) => [name, members.map(({ slug }) => slug)]);
  assert.deepEqual([found('money'), found('finds code'), found('nothing')], [[['Money', ['economist']]], [['Code', ['debugger']]], []]);
  assert.deepEqual(
    ready.map(({ name, members }) => [name, members.map(({ agent }) => agent)]),
    [
      ['Code', ['debugger', 'tester']],
      ['Money', ['economist']],
    ],
  );
});

test('the agents of the page: the user’s first, narrowed by whose they are, by area and by words', () => {
  const rows = [row('p1', { name: 'Mine' }), row('p2', { name: 'My debugger', catalogId: 'debugger' })];
  const listed = (asked) => T.listedAgents({ catalog, rows }, { query: '', area: '', changed: ['p2'], ...asked }).map(({ key }) => key);
  assert.deepEqual(listed(), ['p1', 'p2', 'catalog:tester', 'catalog:economist']);
  assert.deepEqual([listed({ area: 'own' }), listed({ area: 'changed' }), listed({ area: 'code' }), listed({ query: 'money' })], [['p1'], ['p2'], ['p2', 'catalog:tester'], ['catalog:economist']]);
  assert.deepEqual(
    T.AGENTS_SHOWN.map(({ id }) => id),
    ['', 'own', 'changed'],
  );
});

test('what a deletion or a restore loses is said before it', () => {
  assert.equal(T.deleteSquadQuestion(ONE).text, 'Restore defaults brings it back. Its agents stay.');
  assert.equal(T.deleteSquadQuestion({ ...TWO, origin: 'own' }).text, 'It cannot be brought back. It is a member of Outer, which will miss it. Its agents stay.');
  assert.equal(T.restoreSquadQuestion(ONE).title, 'Restore one?');
  assert.match(T.restoreAgentQuestion('Debugger').text, /Its memory, sessions and actions stay/);
  assert.match(T.RESTORE_QUESTIONS.squads.text, /Your own squads stay/);
  assert.match(T.RESTORE_QUESTIONS.agents.text, /Your own agents do not change/);
  assert.equal(T.SQUADS_WORDS.page, 'Agents & Squads');
  assert.deepEqual([T.AGENTS_FILE_WORDS.squads.title, T.AGENTS_FILE_WORDS.agents.title], ['Squads as JSON', 'Agents as JSON']);
});

test('how many were changed, exported and imported', () => {
  assert.deepEqual([T.changedText('squads', 0), T.changedText('agents', 0)], ['The squads of Axiboard are as it brings them.', 'The agents of the catalog are as it brings them.']);
  assert.deepEqual([T.changedText('squads', 1), T.changedText('agents', 2)], ['You changed or deleted 1 squad of Axiboard.', 'You changed 2 agents of the catalog.']);
  assert.deepEqual([T.exportedAgentsText('squads', 12), T.exportedAgentsText('agents', 1)], ['Exported 12 squads.', 'Exported 1 agent.']);
  assert.equal(T.importedAgentsText({ agents: 1, squads: 2 }), 'Imported 2 squads and 1 agent.');
  assert.equal(T.importedAgentsText({ agents: 3, squads: 0 }), 'Imported 3 agents.');
  assert.equal(T.importedAgentsText({ agents: 0, squads: 1 }), 'Imported 1 squad.');
  assert.equal(T.importedAgentsText({ agents: 0, squads: 0 }), 'Imported nothing.');
});

test('an import in a line, and what it would write', () => {
  const item = (what, status) => ({ what, status, id: `${what}-${status}` });
  const preview = { token: 't', items: [item('squad', 'new'), item('agent', 'replaces'), item('agent', 'same')], wrong: [{ what: 'squad', name: 'X', reason: 'No' }] };
  assert.equal(T.importSummary(preview), '1 new · 1 replaced · 1 as they are here already · 1 not imported');
  assert.equal(T.importSummary({ token: 't', items: [], wrong: [] }), 'The file is empty.');
  assert.deepEqual(T.importChanges(preview).map(T.importItemLine), ['Squad · new', 'Agent · replaces the one here']);
});
