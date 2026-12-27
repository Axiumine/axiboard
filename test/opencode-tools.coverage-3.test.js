// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Axiboard's tools for OpenCode sessions where the other tests do not go, for what a session holds while it runs:
// the calls of a session that ended, instructions the service refuses, a connection awaited while the session ends or
// loses its tools, the old text taken away, a re-key of another session, and a session that moves to a folder that
// cannot be connected or that its database cannot name. The world is testing/opencode-tools-rig.js.
const srcPaths = require('../testing/paths');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { APP, HOME, makeRig, launch, settle } = require('../testing/opencode-tools-rig');

const { serverName, instructionsFor } = require(srcPaths.file('opencode-tools'));
const { REFUSALS } = require(srcPaths.file('opencode-caller'));

const NO_SCRIPT = { shell: '/opt/none/fish' };
const NEW_FOLDER = '/Users/demo/new';
const deferred = () => {
  let resolve;
  const promise = new Promise((r) => {
    resolve = r;
  });
  return { promise, resolve };
};
const refusing = (state) => (method, apiPath) => (apiPath.includes('/instructions/') ? { status: state.status, body: null } : undefined);
const requestsOf = (rig, method) => rig.record.filter(([kind]) => kind === method);

test('the calls of a session whose process ended are told that it is not open', async (t) => {
  const rig = makeRig(t);
  const { session } = launch(rig, NO_SCRIPT);
  await settle();
  rig.tools.exited(session);
  assert.deepEqual(rig.hosts[0].callerOf({ 'ai.opencode/sessionID': 'ses_new' }, APP), { ok: false, error: REFUSALS.notOpen });
});

test('instructions that the service refuses are said so, when they are written and when they are taken away', async (t) => {
  const state = { status: 500 };
  const rig = makeRig(t, { answer: refusing(state) });
  launch(rig, { ...NO_SCRIPT, isNew: false });
  await settle();
  assert.match(rig.log.lines.at(-1), /the instructions of ses_new were not written: the service answered 500 to the instructions/);

  const working = { status: 204 };
  const second = makeRig(t, { answer: refusing(working) });
  launch(second, { ...NO_SCRIPT, isNew: false });
  await settle();
  working.status = 500;
  second.settings[APP] = false;
  second.tools.settingsChanged();
  await settle();
  assert.match(second.log.lines.at(-1), /the instructions of ses_new were not taken away: the service answered 500 to the instructions/);
});

test('a connection awaited while the session ends, or loses its tools, writes nothing', async (t) => {
  for (const change of ['ends', 'loses its tools']) {
    const rig = makeRig(t);
    const gate = deferred();
    rig.isReady.set(APP, gate.promise);
    const { session } = launch(rig, { ...NO_SCRIPT, isNew: false });
    await settle();
    if (change === 'ends') rig.tools.exited(session);
    else {
      rig.settings[APP] = false;
      rig.tools.settingsChanged();
    }
    gate.resolve(true);
    await settle();
    assert.deepEqual(requestsOf(rig, 'PUT'), [], change);
  }
});

test("a host that has no name for the folder gets the instructions under the app's own", async (t) => {
  const rig = makeRig(t, { serverNameOf: () => null });
  launch(rig, { ...NO_SCRIPT, isNew: false });
  await settle();
  assert.deepEqual(
    requestsOf(rig, 'PUT').map((request) => request[3]),
    [instructionsFor(serverName(rig.dataDir, HOME))],
  );
});

test('the old text of a resumed session is taken away once the service answers, never after the app quit', async (t) => {
  let isUp = false;
  const rig = makeRig(t, { discovered: () => isUp, texts: new Set(['ses_old']), settings: { [APP]: false } });
  launch(rig, { ...NO_SCRIPT, launchId: 'ses_old', isNew: false });
  await settle();
  rig.tools.close();
  isUp = true;
  await rig.timers.advance(500);
  assert.deepEqual(requestsOf(rig, 'DELETE'), []);
});

test('an old text that the service will not take away is said so', async (t) => {
  const rig = makeRig(t, { texts: new Set(['ses_old']), settings: { [APP]: false }, answer: refusing({ status: 500 }) });
  launch(rig, { ...NO_SCRIPT, launchId: 'ses_old', isNew: false });
  await settle();
  assert.match(rig.log.lines.at(-1), /the instructions of ses_old were not taken away: the service answered 500/);
});

test('a session with no folder connected that loses its tools has no text to take away', async (t) => {
  const rig = makeRig(t, { retained: () => null });
  const { session } = launch(rig, { ...NO_SCRIPT, isNew: false });
  await settle();
  assert.equal(session.opencode.folders.length, 0);
  rig.settings[APP] = false;
  rig.tools.settingsChanged();
  await settle();
  assert.equal(session.opencode.tools, false);
  assert.deepEqual(requestsOf(rig, 'DELETE'), []);
});

test('a re-key of another session changes nothing, and the one of a new session gives it its text', async (t) => {
  const rig = makeRig(t, { serverNameOf: () => null });
  const { session } = launch(rig, NO_SCRIPT);
  await settle();
  rig.tools.rekey('nobody', 'nobody-else');
  rig.sessions.set('ses_real', session);
  rig.tools.rekey('another-key', 'ses_real');
  await settle();
  assert.deepEqual(requestsOf(rig, 'PUT'), [], 'a new session has no text before its row is there');
  rig.tools.rekey('temp-1', 'ses_real');
  await settle();
  assert.deepEqual(
    requestsOf(rig, 'PUT').map((request) => request[3]),
    [instructionsFor(serverName(rig.dataDir, HOME))],
  );
});

// --- a session that moves ---

function moving(t, options = {}) {
  const rig = makeRig(t, { folders: { ses_new: NEW_FOLDER }, ...options });
  return { rig, ...launch(rig, { ...NO_SCRIPT, isNew: false }) };
}

test('a session whose new folder cannot be connected stays where it is', async (t) => {
  const { rig, session } = moving(t, { retained: (folder) => (folder === NEW_FOLDER ? null : folder) });
  await settle();
  rig.tools.checkMoves();
  await settle();
  assert.deepEqual(session.opencode.folders, [APP]);
  assert.deepEqual(requestsOf(rig, 'release'), []);
});

test('a session that ends or loses its tools while its new folder connects keeps nothing of the move', async (t) => {
  for (const change of ['ends', 'loses its tools']) {
    const { rig, session } = moving(t);
    const gate = deferred();
    rig.isReady.set(NEW_FOLDER, gate.promise);
    await settle();
    rig.tools.checkMoves();
    await settle();
    if (change === 'ends') rig.tools.exited(session);
    else {
      rig.settings[APP] = false;
      rig.tools.settingsChanged();
    }
    const releasedBefore = requestsOf(rig, 'release').length;
    gate.resolve(true);
    await settle();
    assert.equal(requestsOf(rig, 'release').length, releasedBefore, `${change}: the old folder is not released a second time`);
  }
});

test("a database that cannot name the session's folder leaves it where it is", async (t) => {
  const { rig, session } = moving(t, { folders: { ses_new: new Error('database is locked') } });
  await settle();
  assert.doesNotThrow(() => rig.tools.checkMoves());
  await settle();
  assert.deepEqual(session.opencode.folders, [APP]);
  assert.equal(requestsOf(rig, 'retain').length, 1);
});
