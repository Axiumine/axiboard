// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What follows the start of an agent's session (src/main/agents/agent-launch.ts): its link and file under new ids, the
// check of a start that nobody was asked about, the scheduled tasks and the accounts that agents use.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const paths = require('../testing/paths');
const { launchRig } = require('./helpers/agent-launch-rig');
const { createAgentLaunches } = require(paths.file('src/main/agents/agent-launch.ts'));

const rigFor = (t, options) => {
  const rig = launchRig(options);
  t.after(rig.close);
  return rig;
};

test('a change of id takes the link and the file with it, and a fork of the process keeps both agents', (t) => {
  const rig = rigFor(t);
  rig.add('a');
  rig.run('temp', { agentProfileId: 'a' });
  rig.launches.moved('temp', 'real');
  assert.equal(rig.store.links.linkOf('temp'), null);
  assert.equal(rig.store.links.linkOf('real').profileId, 'a');
  assert.equal(fs.readFileSync(path.join(rig.dir, 'context', 'temp.to'), 'utf8'), 'real');
  rig.launches.inherited('real', 'next');
  assert.equal(rig.store.links.linkOf('real').profileId, 'a');
  assert.equal(rig.store.links.linkOf('next').profileId, 'a');
  assert.deepEqual(rig.seen.changed, ['a', 'a', 'a']);
  rig.launches.inherited('plain', 'other');
  rig.launches.moved('plain', 'other');
  assert.equal(rig.seen.changed.length, 3, 'a session without an agent tells nothing');
});

test('a link that cannot be written is logged and never fails the session', (t) => {
  const rig = rigFor(t);
  rig.add('a');
  const { agentLink } = rig.start({ agentProfileId: 'a' });
  rig.database.exec('DROP TABLE agent_profile_sessions');
  assert.doesNotThrow(() => rig.launches.started('s1', agentLink));
  assert.match(rig.seen.error[0], /the agent of s1 could not be recorded/);
});

test('before the app connects them, nothing is recorded and nothing is checked', async () => {
  const launches = createAgentLaunches();
  assert.doesNotThrow(() => {
    launches.started('s', { sessionId: 's' });
    launches.moved('s', 't');
    launches.inherited('s', 't');
  });
  assert.equal(launches.scheduled('job'), null);
  assert.equal(launches.accountUser('work'), null);
  assert.equal(await launches.startRefusal({ profileId: 'a' }), null);
});

test('only a new start that no window asked for is checked, with the account and CLI it would use', async (t) => {
  const asked = [];
  const rig = rigFor(t, {
    refusal: async (request) => {
      asked.push(request);
      return 'The weekly limit of this account is reached.';
    },
  });
  rig.add('a', { claudeConfigDir: 'work' });
  const options = rig.start({ agentProfileId: 'a', projectId: 'p1' });
  const launch = (over) => ({ ...rig.request(), ...over });
  assert.equal(await rig.launches.refusal(launch({ event: {} }), options, 'claude'), null);
  assert.equal(await rig.launches.refusal(launch({ isNew: false }), options, 'claude'), null);
  assert.equal(await rig.launches.refusal(launch({}), { sessionOptions: {} }, 'claude'), null);
  assert.deepEqual(asked, []);
  assert.equal(await rig.launches.refusal(launch({}), options, 'claude'), 'The weekly limit of this account is reached.');
  assert.deepEqual(asked.pop(), { profileId: 'a', projectId: 'p1', projectPath: rig.dir, cli: 'claude', bySession: false });
  await rig.launches.refusal(launch({}), { ...options, sessionOptions: { claudeConfigDir: 'own' }, agentBySession: true }, null);
  assert.deepEqual(asked.pop(), { profileId: 'a', projectId: 'p1', projectPath: rig.dir, bySession: true, claudeConfigDir: 'own' });
  assert.equal(await rig.launches.startRefusal({ profileId: 'a' }), 'The weekly limit of this account is reached.');
});

test('a connection made again forgets the check of the last one', async (t) => {
  const rig = rigFor(t, { refusal: async () => 'no' });
  rig.launches.connect(rig.deps);
  assert.equal(await rig.launches.startRefusal({ profileId: 'a' }), null);
});

test('a task without the user’s approval is told as a session’s', (t) => {
  const rig = rigFor(t, {
    scheduled: {
      mine: { profileId: 'a', approval: { by: 'user', permissions: {}, toolLimit: null }, config: { claude: { model: 'x' } } },
      theirs: { profileId: 'a', approval: { by: 'session', permissions: {}, toolLimit: null } },
      old: { profileId: 'a', approval: null },
      plain: { profileId: null, approval: null },
    },
  });
  assert.deepEqual(rig.launches.scheduled('mine'), { profileId: 'a', bySession: false, config: { claude: { model: 'x' } } });
  assert.deepEqual(rig.launches.scheduled('theirs'), { profileId: 'a', bySession: true, config: {} });
  assert.deepEqual(rig.launches.scheduled('old'), { profileId: 'a', bySession: true, config: {} });
  assert.equal(rig.launches.scheduled('plain'), null);
  assert.equal(rig.launches.scheduled('gone'), null);
});

test('an account that an agent uses is told with the agent’s name', (t) => {
  const rig = rigFor(t);
  rig.add('a', { claudeConfigDir: 'work' });
  assert.equal(rig.launches.accountUser('work'), 'Agent a');
  assert.equal(rig.launches.accountUser('home'), null);
});
