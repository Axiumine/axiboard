// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What a window may ask about the agent profiles (src/main/agents/ipc.ts): every argument is checked, and a refusal
// is an `{ error }`, never a throw.
const test = require('node:test');
const assert = require('node:assert/strict');
const paths = require('../testing/paths');
const { profilesWorld } = require('./helpers/agent-profiles-world');

const { registerAgents } = require(paths.file('src/main/agents/ipc.ts'));

function setup() {
  const world = profilesWorld();
  const handlers = new Map();
  registerAgents({ handle: (channel, fn) => handlers.set(channel, fn) }, world.agents);
  const ask = (channel, ...args) => handlers.get(channel)(null, ...args);
  return { ...world, ask };
}

test('a window makes, reads, changes and deletes an agent', () => {
  const { ask } = setup();
  const made = ask('create-agent-profile', { name: 'Reader' });
  assert.equal(ask('get-agent-profile', made.id).name, 'Reader');
  assert.equal(ask('get-agent-profile', 'none'), null);
  assert.equal(ask('update-agent-profile', made.id, { instructions: 'two' }).revision, 2);
  assert.equal(ask('approve-agent-profile', made.id).approved, true);
  assert.equal(ask('duplicate-agent-profile', made.id).name, 'Reader copy');
  assert.equal(ask('set-agent-profile-status', made.id, 'archived').status, 'archived');
  assert.deepEqual(ask('move-agent-profile', made.id, 0), { ok: true });
  assert.equal(ask('restore-agent-revision', made.id, 1).revision, 3);
  assert.equal(ask('get-agent-revisions', made.id).length, 3);
  assert.equal(ask('get-agent-sessions', made.id, 0).total, 0);
  assert.equal(ask('get-agent-profiles').length, 2);
  assert.equal(ask('get-agent-templates').length, 6);
  assert.equal(ask('reset-agent-profile', made.id).id, made.id);
  assert.deepEqual(ask('delete-agent-profile', made.id), { ok: true, pausedSchedules: 0 });
});

test('a default agent is set and cleared for a project or a track only', () => {
  const { ask } = setup();
  const { id } = ask('create-agent-profile', {});
  assert.deepEqual(ask('set-agent-default', 'project', 'p1', id), { ok: true });
  assert.deepEqual(ask('get-agent-defaults', 'p1'), { project: id, tracks: {} });
  assert.deepEqual(ask('set-agent-default', 'project', 'p1', null), { ok: true });
  assert.deepEqual(ask('get-agent-defaults', 'p1'), { project: null, tracks: {} });
  assert.match(ask('set-agent-default', 'folder', 'p1', id).error, /not a choice/);
  assert.match(ask('set-agent-default', 'project', 7, id).error, /not an id/);
  assert.match(ask('set-agent-default', 'project', 'p1', undefined).error, /not an id/);
});

test('what is no id, no status and no place in a list is refused and changes nothing', () => {
  const { ask, events } = setup();
  const { id } = ask('create-agent-profile', {});
  const told = events.length;
  const byId = ['update-agent-profile', 'approve-agent-profile', 'duplicate-agent-profile', 'reset-agent-profile', 'delete-agent-profile', 'move-agent-profile', 'restore-agent-revision', 'get-agent-profile', 'get-agent-revisions', 'get-agent-sessions', 'get-agent-defaults'];
  for (const channel of byId) {
    for (const wrong of [undefined, null, '', 3, {}, 'x'.repeat(201)]) assert.match(ask(channel, wrong, 0).error, /not an id/, channel);
  }
  assert.match(ask('set-agent-profile-status', id, 'deleted').error, /not a choice/);
  for (const wrong of [-1, 1.5, '0', NaN, Infinity, 2 ** 60]) {
    assert.match(ask('move-agent-profile', id, wrong).error, /not a number/);
    assert.match(ask('get-agent-sessions', id, wrong).error, /not a number/);
    assert.match(ask('restore-agent-revision', id, wrong).error, /not a number/);
  }
  assert.equal(events.length, told);
});

test('a draft cannot carry what the form has not: no variables, no arguments, no approval', () => {
  const { ask } = setup();
  for (const draft of [{ env: 'X=1' }, { customArgs: '--yolo' }, { approved: true }, { origin: 'user' }, { id: 'mine' }]) assert.match(ask('create-agent-profile', draft).error, /Unsupported agent setting/);
  const { id } = ask('create-agent-profile', {});
  assert.match(ask('update-agent-profile', id, { approved: true }).error, /Unsupported agent setting/);
  assert.equal(ask('get-agent-profiles').length, 1);
});
