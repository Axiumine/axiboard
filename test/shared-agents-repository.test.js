// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The agents and squads of a repository on the desktop and on Axiboard Server (shared/src/agents-repository.ts): how each
// one is, what a look at it brings and what a write of it changes.
const test = require('node:test');
const assert = require('node:assert/strict');
const T = require('../shared/src/agents-repository.ts');

const item = (state, more = {}) => ({ what: 'agent', id: 'a', name: 'Reviewer', state, reason: '', here: null, ...more });
const here = (approved, name = 'Reviewer') => ({ id: 'x', name, approved });

test('each state has its words and what can be done with it', () => {
  const states = ['new', 'same', 'changedThere', 'changedHere', 'changedBoth', 'another', 'gone', 'unreadable'];
  assert.deepEqual(
    states.map((state) => T.actionsOf(item(state))),
    [['look'], [], ['look'], ['write'], ['look', 'write'], ['look'], ['stop'], []],
  );
  assert.equal(T.stateText(item('new')), 'Not here yet');
  assert.equal(T.stateText(item('unreadable', { reason: 'Too large.' })), 'It cannot be read. Too large.');
  assert.equal(T.stateText(item('another')), 'You have another agent with this name');
  assert.equal(T.stateText(item('another', { here: here(true) })), 'You have another agent with this name');
  assert.equal(T.stateText(item('another', { here: here(true, 'Mine') })), 'You have another agent with this name: Mine');
  assert.equal(T.stateText(item('same', { here: here(false) })), 'Up to date · Waits for your approval');
  assert.equal(T.isWaiting(item('same', { here: here(true) })), false);
  assert.equal(T.isWaiting(item('another', { here: here(false) })), false);
});

test('a repository says where it is read, and the list says what it has', () => {
  assert.deepEqual([T.kindName('squad'), T.kindName('agent')], ['Squad', 'Agent']);
  assert.equal(T.placeText({ folder: '/r', branch: 'main' }), '/r, on main');
  assert.equal(T.placeText({ folder: '/r', branch: '' }), '/r');
  const repositories = [
    { items: [item('new')], problem: '' },
    { items: [], problem: 'It is a link.' },
    { items: [], problem: '' },
  ];
  assert.equal(T.shownRepositories(repositories).length, 2);
  assert.equal(T.foundText([]), T.REPOSITORY_WORDS.none);
  assert.equal(T.foundText([repositories[0]]), '1 agent or squad in 1 repository.');
  assert.equal(T.foundText([repositories[0], repositories[0]]), '2 agents and squads in 2 repositories.');
  assert.equal(T.stoppedText('Reviewer', 'app'), 'Reviewer no longer follows app. It stays here as it is.');
  assert.match(T.replaceNote('squad', 'Mine'), /a new squad, and Mine stays/);
});

test('a look and a write are counted in a line', () => {
  assert.equal(T.lookText([{ status: 'new' }, { status: 'replaces' }, { status: 'same' }, { status: 'same' }]), '1 new · 1 changed · 2 the same');
  assert.equal(T.lookItemLine({ what: 'agent', status: 'same' }), 'Agent · as it is here already');
  assert.equal(T.lookItemLine({ what: 'squad', status: 'new' }), 'Squad · new');
  const file = (before, text = 'b') => ({ path: 'p', text, before });
  assert.deepEqual(
    [null, 'a', 'b'].map((before) => T.fileState(file(before))),
    ['new', 'changed', 'the same'],
  );
  assert.equal(T.isChanged(file(null)), false);
  assert.equal(T.writeText({ stops: [{ file: 'p', what: 'secret', count: 1 }], files: [], removed: [] }), T.REPOSITORY_WORDS.stopped);
  assert.equal(T.writeText({ stops: [], files: [file(null), file('a')], removed: ['q'] }), '1 new · 1 changed · 1 removed');
  assert.equal(T.writeText({ stops: [], files: [], removed: [] }), T.REPOSITORY_WORDS.nothingToWrite);
  assert.equal(T.writtenText({ folder: '/r', files: 0 }), T.REPOSITORY_WORDS.follows);
  assert.match(T.writtenText({ folder: '/r', files: 1 }), /^1 file changed in \/r\. Nothing was staged/);
  assert.match(T.writtenText({ folder: '/r', files: 2 }), /^2 files changed/);
});

test('a write goes to the repository picked, else the only one, else the one that has it already', () => {
  const followed = (repository, more = {}) => ({ repository, items: [item('same', { here: here(true), ...more })] });
  const shared = { what: 'agent', id: 'x' };
  const all = [followed('a', { state: 'another' }), followed('b', { what: 'squad' }), followed('c')];
  assert.equal(T.chosenOf(all, 'b', shared), all[1]);
  assert.equal(T.chosenOf(all, 'nowhere', shared), undefined);
  assert.equal(T.chosenOf([all[0]], '', shared), all[0]);
  assert.equal(T.chosenOf(all, '', shared), all[2]);
  assert.equal(T.chosenOf(all, '', { what: 'agent', id: 'y' }), undefined);
});
