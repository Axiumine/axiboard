// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Axiboard's tools for OpenCode sessions where the other tests do not go, for the start and the end of a session: the
// state folder of the app, a model that is checked or refused, what the launch script's connection does with a
// terminal that cannot be labelled, a folder that cannot be resolved, the stop of an ended session, and the code
// graph turned off. The world is testing/opencode-tools-rig.js.
const srcPaths = require('../testing/paths');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { APP, GONE, HOME, makeRig, launch, settle } = require('../testing/opencode-tools-rig');

const { serverName, instructionsFor, NOT_STARTED } = require(srcPaths.file('opencode-tools'));

const SERVER = { name: 'codebase-memory-mcp', config: { type: 'local', command: ['/opt/cbm'] } };
const models = (list) => ({ status: 200, body: { data: list } });
const asked = (rig) => ({ launchId: 'ses_new', projectPath: APP, isNew: true, options: { opencodeModel: 'p/m' }, shell: '/bin/zsh', ...rig });

test("the app's state folder is XDG_STATE_HOME when that is absolute, and ~/.local/state otherwise", async (t) => {
  const absolute = makeRig(t, { env: { XDG_STATE_HOME: '/custom/state' } });
  const relative = makeRig(t, { env: { XDG_STATE_HOME: 'relative/state' } });
  for (const rig of [absolute, relative]) {
    const checked = rig.tools.checkChoice(asked({}));
    await rig.timers.advance(3000);
    assert.deepEqual(await checked, { model: 'p/m', variant: undefined, isChecked: false }, 'the service lists no models yet');
  }
  assert.equal(absolute.services[0].stateHome, '/custom/state');
  assert.equal(relative.services[0].stateHome, `${HOME}/.local/state`);
});

test('a chosen model is checked in the folder as it is when it cannot be resolved, and a name the folder lacks refuses the start', async (t) => {
  const rig = makeRig(t, { answer: (method, apiPath) => (apiPath === '/api/model' ? models([{ providerID: 'p', id: 'm' }]) : undefined) });
  assert.deepEqual(await rig.tools.checkChoice(asked({ projectPath: GONE })), { model: 'p/m', variant: undefined, isChecked: true, stateHome: `${HOME}/.local/state` });
  assert.equal(
    rig.record.some(([, apiPath, directory]) => apiPath === '/api/model' && directory === GONE),
    true,
  );

  const refused = rig.tools.checkChoice(asked({ options: { opencodeModel: 'p/other' } }));
  await rig.timers.advance(3000);
  const result = await refused;
  assert.match(result.error, /OpenCode has no model named "p\/other" for this folder/);
});

test('a plan that follows a check which named no state folder records none', (t) => {
  const rig = makeRig(t);
  const plan = rig.tools.plan({ launchId: 'ses_new', projectPath: APP, isNew: true, options: {}, shell: '/bin/zsh', choice: { model: 'p/m', variant: 'high', isChecked: true } });
  assert.deepEqual([plan.isChecked, plan.checkedIn, plan.model, plan.variant], [true, null, 'p/m', 'high']);
  assert.equal(rig.tools.plan({ launchId: 'ses_new', projectPath: APP, isNew: true, options: { opencodeEffort: 'high' }, shell: '/bin/zsh' }).error, NOT_STARTED);
});

test("what the launch script's connection has: a name for the instructions, and a terminal that cannot be labelled", async (t) => {
  const rig = makeRig(t, { serverNameOf: () => null });
  const throwing = {
    relabel() {
      throw new Error('the terminal is gone');
    },
  };
  const first = launch(rig, { key: 'a', launchId: 'ses_a', extra: { pty: throwing } });
  const second = launch(rig, { key: 'b', launchId: 'ses_b', projectPath: '/Users/demo/other', extra: { pty: undefined } });
  assert.ok(first.plan.script && second.plan.script);
  const connection = rig.prepared[0].deps.connect('/state/one');
  assert.equal(await connection.instructions(APP), instructionsFor(serverName(rig.dataDir, HOME)), "a host with no name for the folder gives the app's");
  assert.doesNotThrow(() => rig.prepared[1].deps.connect('/state/two'));
  rig.tools.discard(first.plan);
  rig.tools.discard(second.plan);
});

test('a session in a folder that cannot be resolved is asked about under the folder as it is', async (t) => {
  const rig = makeRig(t);
  const { session } = launch(rig, { projectPath: GONE, shell: '/opt/none/fish', isNew: false });
  assert.equal(session.opencode.canHaveTools, true);
  assert.equal(await rig.tools.state('temp-1'), 'unknown');
  assert.equal(
    rig.record.some(([, , directory]) => directory === GONE),
    true,
  );
});

test('an ended session is stopped where it ended: in the folder as it is, or with none named, or resolved', async (t) => {
  const rig = makeRig(t);
  const notConfirmed = { stopped: false, automations: 'not checked' };
  assert.deepEqual(await rig.tools.stopEnded('ses_a', GONE), notConfirmed);
  assert.deepEqual(await rig.tools.stopEnded('ses_a', null), notConfirmed);
  assert.deepEqual(await rig.tools.stopEnded('ses_a', APP), notConfirmed);
  assert.equal(rig.tools.stopEnded('not-an-id', APP), null);
});

test('the code graph turned off leaves the sessions that have none, and takes it from the folders of those that do', async (t) => {
  const rig = makeRig(t);
  const withGraph = launch(rig, { key: 'g', launchId: 'ses_g', projectPath: '/Users/demo/app/sub', shell: '/opt/none/fish', graph: SERVER });
  launch(rig, { key: 'n', launchId: 'ses_n', projectPath: '/Users/demo/elsewhere', shell: '/opt/none/fish' });
  const unresolved = launch(rig, { key: 'u', launchId: 'ses_u', projectPath: GONE, shell: '/opt/none/fish', graph: SERVER });
  const waiting = launch(rig, { key: 'w', launchId: 'ses_w', projectPath: '/Users/demo/gone/waiting', graph: SERVER });
  await settle();
  assert.equal(waiting.session.opencode.graphFolder, null, 'its launch script has not got to the graph');
  assert.equal(withGraph.session.opencode.graphFolder, '/Users/demo/app/sub');
  assert.equal(unresolved.session.opencode.graphFolder, GONE);

  rig.tools.graphOff(['/Users/demo/app/', '/Users/demo/gone/app', '/Users/demo/gone/waiting']);
  assert.equal(withGraph.session.opencode.graph, null);
  assert.equal(unresolved.session.opencode.graph, null);
  assert.equal(waiting.session.opencode.graph, null);
  const removed = rig.graphs.flatMap((graph) => graph.calls.filter(([call]) => call === 'remove').map(([, folder]) => folder));
  assert.deepEqual([...new Set(removed)].sort(), ['/Users/demo/app/', '/Users/demo/app/sub', GONE, '/Users/demo/gone/waiting'].sort());
});

test('a folder of another project that keeps the graph on is not taken from', async (t) => {
  const rig = makeRig(t);
  const session = launch(rig, { projectPath: '/Users/demo/app/sub', shell: '/opt/none/fish', graph: SERVER }).session;
  await settle();
  rig.tools.graphOff(['/Users/demo/app'], ['/Users/demo/app/sub']);
  assert.notEqual(session.opencode.graph, null);
});
