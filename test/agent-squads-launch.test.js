// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A squad of agents started from "New squad…" (src/main/agents/squads/launch.ts, app/squad-start.ts): one session, which
// leads it; and what a device's list of presets says of the squads (remote-squad.ts).
const test = require('node:test');
const assert = require('node:assert/strict');
const paths = require('../testing/paths');
const { createAgentWorld } = require('./helpers/agent-tools-rig');

const { leadPlan } = require(paths.file('src/main/agents/squads/launch.ts'));
const { squadList, squadToLead } = require(paths.file('src/main/agents/squads/for-sessions.ts'));
const { startSquad } = require(paths.file('squad-launch'));
const { register } = require(paths.file('src/main/app/squad-start.ts'));
const { createRemoteApi } = require(paths.file('src/main/remote-api.ts'));

const BUG = {
  id: 'bug-squad',
  name: 'Bug squad',
  purpose: 'Finds and fixes',
  how: 'In turn.',
  members: [
    { agent: 'debugger', part: 'Finds' },
    { agent: 'economist', part: '' },
  ],
};
const BIG = {
  id: 'big-squad',
  name: 'Big squad',
  purpose: 'All of it',
  how: '',
  members: [
    { squad: 'bug-squad', part: 'The bugs' },
    { agent: 'nobody', part: '' },
  ],
};
const squadsOf = () => createAgentWorld(undefined, [BUG, BIG]).agents.squads;

test('the only session of a squad of agents leads it: its prompt names the squad and has the goal', () => {
  const squads = squadsOf();
  const [lead, ...others] = leadPlan(squads, { presetId: 'bug-squad', goal: ' the crash ', clis: { lead: 'codex' } });
  assert.deepEqual([lead.name, lead.role, lead.runtime, others], ['lead', 'lead', 'codex', []]);
  assert.match(lead.initialPrompt, /^@bug-squad the crash\n\(Axiboard squad "bug-squad": call list_agents with "squad"/);
  for (const clis of [undefined, null, { lead: 'gemini' }]) assert.equal(leadPlan(squads, { presetId: 'bug-squad', goal: 'g', clis })[0].runtime, 'claude');
  for (const goal of [undefined, '  ', 5]) assert.throws(() => leadPlan(squads, { presetId: 'bug-squad', goal }), { message: 'Write the goal of the squad.' });
  for (const presetId of ['pair', 'ghost', undefined]) assert.equal(leadPlan(squads, { presetId, goal: 'g' }), null);
});

test('New squad… starts a squad of agents where it starts the presets, and a device sees both', async () => {
  const { agents } = createAgentWorld(undefined, [BUG, BIG]);
  const launched = [];
  const handlers = {};
  register({ handle: (name, fn) => (handlers[name] = fn) }, () => ({
    ...{ startSquad, agents, log: { error() {} }, effectiveSettings: () => ({ agentSessions: true }) },
    sessionLauncher: {
      async launch(spec, trusted) {
        launched.push([spec, trusted]);
        return { sessionId: `s${launched.length}` };
      },
    },
    projects: { resolveScheduleContext: () => ({ target: { projectPath: '/demo', projectId: 'p1', trackId: null, projectName: 'App' } }) },
    dbModule: { squadMembers: () => [{ sessionId: 's1', squadName: 'lead' }], rekeySessionLaunch() {} },
  }));
  const answer = await handlers['start-squad'](null, { projectId: 'p1', presetId: 'bug-squad', goal: 'the crash', clis: {} });
  assert.deepEqual([answer.error, answer.sessions.length, launched.length], [undefined, 1, 1]);
  assert.match(launched[0][0].initialPrompt, /^@bug-squad the crash/);
  assert.deepEqual(await handlers['start-squad'](null, { projectId: 'p1', presetId: 'bug-squad', goal: '' }), { error: 'Write the goal of the squad.' });
  assert.deepEqual(await handlers['start-squad'](null, { projectId: 'p1', presetId: 'ghost', goal: 'g' }), { error: 'There is no squad preset named "ghost".' });

  const { presets, squads, clis } = (await createRemoteApi({ getHandler: () => null }).call('get-squad-presets', [], null)).result;
  assert.deepEqual(Object.keys(presets), ['pair', 'trio', 'star', 'bug-squad', 'big-squad']);
  assert.deepEqual(presets['bug-squad'], [{ name: 'lead', role: 'lead', cli: 'claude' }]);
  assert.deepEqual(squads[0], { id: 'bug-squad', name: 'Bug squad', purpose: 'Finds and fixes', sessions: 2 });
  assert.deepEqual(clis, ['claude', 'codex', 'opencode']);
});

test('who leads a squad is told of each member: how to start one, and what stops another', () => {
  const rows = squadsOf().callable();
  const { members, how, mostSessions, note } = squadToLead(rows, 'big-squad');
  assert.match(how, /left this to you/);
  assert.equal(mostSessions, 4);
  assert.match(members[0].promptStart, /^@bug-squad/);
  assert.equal(members[0].squad, 'bug-squad');
  assert.match(members[1].problem, /deleted/);
  assert.match(note, /^You lead this squad/);
  assert.deepEqual(
    squadList(rows, 'fixes').map(({ squad }) => squad),
    ['bug-squad'],
  );
});
