// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A conversation that goes on (src/main/agents/agent-launch.ts): a resume, a fork and Continue keep the agent and its
// limits, and one whose agent cannot be used keeps what restricts it.
const test = require('node:test');
const assert = require('node:assert/strict');
const { launchRig } = require('./helpers/agent-launch-rig');

const rigFor = (t, options) => {
  const rig = launchRig(options);
  t.after(rig.close);
  return rig;
};
const resume = (rig, sessionId, options, how = {}) => rig.start(options, { sessionId, isNew: false, startFresh: false, ...how });
const edit = (rig, id, over) => rig.store.save({ ...rig.store.get(id), ...over });

test('a resume keeps the agent and what it began with, takes permissions that got stricter and none that got wider', (t) => {
  const rig = rigFor(t);
  rig.add('a', { model: 'opus', permissions: { permissionMode: 'acceptEdits' } });
  rig.add('b');
  rig.run('s1', { agentProfileId: 'a' });
  edit(rig, 'a', { model: 'haiku', revision: 2, permissions: { permissionMode: 'bypassPermissions' } });
  const wider = resume(rig, 's1', { agentProfileId: 'b' });
  assert.equal(wider.agentLink.profileId, 'a', 'a session keeps its agent, whatever is asked');
  assert.deepEqual([wider.agentLink.revision, wider.sessionOptions.model, wider.sessionOptions.permissionMode], [1, 'opus', 'acceptEdits']);
  assert.equal(wider.sessionOptions.agentStart.born, true);
  edit(rig, 'a', { permissions: { permissionMode: 'plan' } });
  assert.equal(resume(rig, 's1', {}).sessionOptions.permissionMode, 'plan');
});

test('a resume that another session asks for gets no wider than the folder', (t) => {
  const rig = rigFor(t);
  rig.add('a', { permissions: { dangerouslySkipPermissions: true } });
  rig.run('s1', { agentProfileId: 'a' });
  const called = resume(rig, 's1', { launch: { launchedBy: 'lead' } });
  assert.equal(called.sessionOptions.dangerouslySkipPermissions, undefined);
  assert.equal(called.agentBySession, true);
});

test('a session that goes on for a limited one is held to what that one may use', (t) => {
  const rig = rigFor(t);
  rig.add('a');
  rig.add('reader', { toolGroups: ['read'] });
  rig.run('lead', { agentProfileId: 'reader' });
  rig.run('s1', { agentProfileId: 'a' });
  resume(rig, 's1', { launch: { launchedBy: 'lead' } });
  assert.deepEqual(rig.store.links.linkOf('s1').toolLimit, ['read']);
  resume(rig, 's1', { launch: { launchedBy: 'free' } });
  assert.deepEqual(rig.store.links.linkOf('s1').toolLimit, ['read'], 'never wider again');
});

test('a fork is of its source’s agent, at its revision, with its choices and its limit', (t) => {
  const rig = rigFor(t, { scheduled: { job: { profileId: 'a', approval: { by: 'user', permissions: {}, toolLimit: ['read'] }, config: {} } } });
  rig.add('a', { model: 'opus' });
  rig.run('source', { scheduleId: 'job' });
  edit(rig, 'a', { model: 'haiku', revision: 3 });
  const fork = rig.start({ forkFrom: 'source' }, { sessionId: 'fork' });
  assert.deepEqual([fork.agentLink.profileId, fork.agentLink.revision, fork.agentLink.fromSessionId], ['a', 1, 'source']);
  assert.deepEqual(fork.agentLink.toolLimit, ['read']);
  assert.equal(fork.sessionOptions.model, 'opus');
  assert.equal(fork.sessionOptions.agentStart.born, true);
});

test('Continue with the same agent stays read-only and limited; another agent or Ask does not inherit', (t) => {
  const rig = rigFor(t, { scheduled: { job: { profileId: 'a', approval: { by: 'user', permissions: {}, toolLimit: ['read'] }, config: {} } } });
  rig.add('a');
  rig.add('b');
  rig.run('old', { scheduleId: 'job', agentReadOnly: true });
  const same = rig.start({ agentProfileId: 'a', continueFrom: 'old' }, { sessionId: 'n1' });
  assert.equal(same.sessionOptions.agentStart.readOnly, true);
  assert.equal(same.sessionOptions.permissionMode, 'plan');
  assert.deepEqual(same.agentLink.toolLimit, ['read']);
  for (const [sessionId, options] of [
    ['n2', { agentProfileId: 'b', continueFrom: 'old' }],
    ['n3', { agentProfileId: 'a', continueFrom: 'old', agentHow: 'asked' }],
    ['n4', { agentProfileId: 'a', continueFrom: 'nobody' }],
    ['n5', { agentProfileId: 'a', continueFrom: 12 }],
  ]) {
    const other = rig.start(options, { sessionId });
    assert.deepEqual([other.sessionOptions.agentStart.readOnly, other.agentLink.toolLimit], [false, null], sessionId);
  }
});

test('a resume of a deleted agent’s session stays read-only, goes on without it and says so in the window', (t) => {
  const rig = rigFor(t);
  rig.add('a', { model: 'opus' });
  rig.run('s1', { agentProfileId: 'a', agentReadOnly: true });
  rig.store.delete('a');
  const gone = resume(rig, 's1', { dangerouslySkipPermissions: true }, { event: {} });
  assert.equal(gone.refused, undefined);
  assert.equal(gone.agentLink, undefined);
  assert.equal(gone.sessionOptions.agentStart, undefined);
  assert.deepEqual([gone.sessionOptions.agentReadOnly, gone.sessionOptions.permissionMode, gone.sessionOptions.dangerouslySkipPermissions, gone.sessionOptions.model], [true, 'plan', false, undefined]);
  assert.deepEqual(rig.seen.status, ['Resumed without its agent. This agent was deleted. Choose another one.']);
  assert.equal(resume(rig, 's1', {}).sessionOptions.agentReadOnly, true);
  assert.equal(rig.seen.status.length, 1, 'no window asked: nothing is said');
  assert.equal(rig.seen.warn.length, 2);
});

test('a resume of an archived agent’s session keeps its permissions, without read-only when it was not', (t) => {
  const rig = rigFor(t);
  rig.add('a', { permissions: { permissionMode: 'acceptEdits' } });
  rig.run('s1', { agentProfileId: 'a' });
  edit(rig, 'a', { status: 'archived' });
  const gone = resume(rig, 's1', { permissionMode: 'bypassPermissions' });
  assert.equal(gone.sessionOptions.permissionMode, 'acceptEdits');
  assert.equal(gone.sessionOptions.agentReadOnly, undefined);
});

test('a deleted agent with no permissions of its own leaves the options of the resume as they are', (t) => {
  const rig = rigFor(t);
  rig.add('a');
  rig.run('s1', { agentProfileId: 'a' });
  rig.store.delete('a');
  assert.equal(rig.store.links.linkOf('s1').choices, null);
  const options = { model: 'sonnet' };
  assert.deepEqual(resume(rig, 's1', options).sessionOptions, options);
});

test('a session that asks for a missing agent and has none resumes as it is', (t) => {
  const rig = rigFor(t);
  const options = { agentProfileId: 'none' };
  const result = resume(rig, 's1', options);
  assert.equal(result.sessionOptions, options);
  assert.equal(result.refused, undefined);
});

test('a resume with no options at all still starts as the session’s agent', (t) => {
  const rig = rigFor(t);
  rig.add('a', { model: 'opus' });
  rig.run('s1', { agentProfileId: 'a' });
  const bare = resume(rig, 's1', undefined);
  assert.equal(bare.sessionOptions.agentStart.profileId, 'a');
  assert.equal(bare.sessionOptions.model, 'opus');
});
