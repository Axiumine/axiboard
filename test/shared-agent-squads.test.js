// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What a squad of agents may hold (shared/src/agent-squads.ts), and the ones the app brings
// (src/common/squads/default-squads.json) against the catalog they take their agents from.
const test = require('node:test');
const assert = require('node:assert/strict');
const S = require('../shared/src/agent-squads.ts');
const { squads } = require('../src/common/squads/default-squads.json');
const { agents } = require('../templates/agent-catalog/catalog.json');

const TWO = [{ agent: 'debugger', part: 'Finds it' }, { squad: 'other-squad' }];
const squad = (more = {}) => ({ name: 'Mine', purpose: 'Does things', how: '', members: TWO, ...more });

test('a squad is read clean: lines without breaks, a part that is not said empty, and nothing it does not know', () => {
  const read = S.readSquad({ ...squad({ name: '  My \n squad ', purpose: 'One\nline', how: ' First.\r\nThen. ' }), id: 'x', origin: 'own', members: [{ agent: 'debugger', part: ' Finds\tit ', slug: 'debugger', problem: '' }, TWO[1]] });
  assert.deepEqual(read, {
    name: 'My squad',
    purpose: 'One line',
    how: 'First.\nThen.',
    members: [
      { agent: 'debugger', part: 'Finds it' },
      { squad: 'other-squad', part: '' },
    ],
  });
  assert.deepEqual(read.members.map(S.isSquadMember), [false, true]);
  assert.equal(S.readSquad(squad({ how: undefined })).how, '');
});

test('what cannot be a squad is refused with the reason', () => {
  const refused = (value, message) => assert.throws(() => S.readSquad(value), { message });
  refused(null, 'The squad has no name');
  refused(squad({ name: ' ' }), 'The squad has no name');
  refused(squad({ name: 5 }), 'The name must be text');
  refused(squad({ name: 'n'.repeat(S.SQUAD_NAME_MAX + 1) }), 'The name is longer than 60 characters');
  refused(squad({ purpose: '' }), 'Write what the squad is for: sessions choose by it');
  refused(squad({ purpose: 'p'.repeat(S.SQUAD_PURPOSE_MAX + 1) }), 'What it is for is longer than 200 characters');
  refused(squad({ how: 'h'.repeat(S.SQUAD_HOW_MAX + 1) }), 'How they work is longer than 4000 characters');
  refused(squad({ how: {} }), 'How they work must be text');
  for (const members of [undefined, 'two', TWO.slice(1), Array.from({ length: S.SQUAD_MEMBERS_MAX + 1 }, () => TWO[0])]) refused(squad({ members }), 'A squad has from 2 to 6 members');
  for (const member of [null, {}, { agent: '' }, { agent: 'a'.repeat(101) }, { squad: 3 }, { agent: 'a', squad: 'b' }]) refused(squad({ members: [TWO[0], member] }), 'A member of a squad is an agent or a squad');
  refused(squad({ members: [TWO[0], { agent: 'a', part: 'p'.repeat(S.SQUAD_PART_MAX + 1) }] }), 'The part of a member is longer than 400 characters');
});

test('New squad… says what a squad is for and how many sessions it may start, beside the lead', () => {
  const said = 'Finds bugs. One session leads it and starts its agents when their part is due: 4 more sessions at most.';
  for (const purpose of ['Finds bugs', 'Finds bugs.']) assert.equal(S.squadStartNote({ purpose, sessions: 4 }), said);
  assert.equal(S.SQUAD_MEMBERS_MIN, 2);
});

test('the squads of the app are right: each reads as it is written, with an id of its own that no agent has', () => {
  const ids = squads.map(({ id }) => id);
  assert.equal(new Set(ids).size, ids.length);
  assert.equal(new Set(squads.map(({ name }) => name.toLowerCase())).size, ids.length);
  for (const { id, ...fields } of squads) {
    assert.match(id, /^[a-z-]+-squad$/);
    assert.deepEqual(S.readSquad(fields), fields, id);
    assert.ok(fields.how && fields.members.every(({ part }) => part), `${id}: every member has a part, and all of them a way to work`);
    assert.equal(
      agents.some((agent) => agent.id === id),
      false,
      id,
    );
  }
});

test('every member of theirs is there: an agent of the catalog, or a squad that has agents only', () => {
  const known = new Set(agents.map(({ id }) => id));
  for (const { id, members } of squads)
    for (const member of members) {
      if (!S.isSquadMember(member)) assert.ok(known.has(member.agent), `${id}: ${member.agent}`);
      else
        assert.ok(
          squads.find((one) => one.id === member.squad)?.members.every((one) => !S.isSquadMember(one)),
          `${id}: ${member.squad}`,
        );
    }
  assert.ok(squads.some(({ members }) => members.some(S.isSquadMember)));
});
