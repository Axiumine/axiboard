// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A /clear inside Claude Code (src/main/session-transitions*.ts): told by the rows of the new transcript, followed by the
// session of the process that made it and no other, and the agent goes with it.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const paths = require('../testing/paths');
const { world, line } = require('./helpers/session-transitions-rig');
const { launchRig } = require('./helpers/agent-launch-rig');
const { agentLaunches } = require(paths.file('src/main/agents/agent-launch.ts'));
const { readClearSignals, holdsRow } = require(paths.file('src/main/session-transitions-signals.ts'));

const clearRow = (id, launchId, over = {}) => ({ type: 'user', sessionId: id, uuid: 'u-clear', commandRun: { command: 'clear' }, ...(launchId && { session_id: launchId }), ...over });

function app(t, entries) {
  const rig = launchRig();
  agentLaunches.connect(rig.deps);
  rig.add('a');
  const w = world(entries);
  t.after(() => {
    w.cleanup();
    rig.close();
  });
  const link = (id) => agentLaunches.started(id, { sessionId: id, profileId: 'a', profileName: 'Agent a', revision: 1, how: 'started', fromSessionId: null, projectId: null, choices: null, toolLimit: null, startedAt: '2026-05-04' });
  return { ...w, rig, link };
}

test('a /clear is followed by the session whose process it was, and the old conversation keeps its agent', (t) => {
  const a = app(t, [['s', 'S', {}]]);
  a.link('S');
  a.write('N', clearRow('N', 'S'));
  a.detect();
  assert.equal(a.sessions.s.realSessionId, 'N');
  assert.equal(a.rig.store.links.linkOf('N').profileId, 'a');
  assert.equal(a.rig.store.links.linkOf('S').profileId, 'a');
});

test('the launch id of an adopted process is the one it was started on, not the one it goes by', (t) => {
  const a = app(t, [['s', 'N1', { launchedAs: 'S' }]]);
  a.write('N2', clearRow('N2', 'S'));
  a.detect();
  assert.equal(a.sessions.s.realSessionId, 'N2');
});

test('a /clear of another process is not taken, and one with no turn yet is looked at again', (t) => {
  const a = app(t, [['s', 'S', {}]]);
  a.write('OTHER', clearRow('OTHER', 'elsewhere', { uuid: 'u-other' }));
  a.write('EARLY', clearRow('EARLY', null));
  a.detect();
  assert.equal(a.sessions.s.realSessionId, undefined);
  assert.deepEqual([a.sessions.s.knownJsonlFiles.has('OTHER.jsonl'), a.sessions.s.knownJsonlFiles.has('EARLY.jsonl')], [true, false]);
  a.write('EARLY', clearRow('EARLY', null), { type: 'assistant', session_id: 'S' });
  a.detect();
  assert.equal(a.sessions.s.realSessionId, 'EARLY');
});

test('a copy of a conversation that was cleared into (--fork-session) does not move the session', (t) => {
  const a = app(t, [['s', 'S', {}]]);
  a.write('OLD', clearRow('OLD', 'S'));
  a.sessions.s.knownJsonlFiles = new Set(['OLD.jsonl', 'GONE.jsonl']);
  a.write('COPY', clearRow('COPY', 'S'));
  a.detect();
  assert.equal(a.sessions.s.realSessionId, undefined);
  assert.equal(a.sessions.s.knownJsonlFiles.has('COPY.jsonl'), true, 'it is not looked at again');
});

test('a /branch of a cleared conversation is followed as a fork, not as a /clear', (t) => {
  const a = app(t, [['s', 'S', { launchedAs: 'first' }]]);
  a.write('N', clearRow('N', 'first', { forkedFrom: { sessionId: 'S' } }));
  a.detect();
  assert.equal(a.sessions.s.realSessionId, 'N');
});

test('a fork that waited for its id takes its agent with it', (t) => {
  const a = app(t, [['s', 'temp', { forkFrom: 'Z', pendingLaunch: { forkFrom: 'Z', spawnedAt: 0 } }]]);
  a.link('temp');
  a.write('N', { type: 'user', sessionId: 'N', forkedFrom: { sessionId: 'Z' }, message: 'hi' });
  a.detect();
  assert.equal(a.sessions.s.realSessionId, 'N');
  assert.equal(a.rig.store.links.linkOf('temp'), null);
  assert.equal(a.rig.store.links.linkOf('N').profileId, 'a');
});

test('the rows of a /clear are read past a cut line, and a missing transcript says nothing', (t) => {
  const a = app(t, []);
  const file = path.join(a.dir, a.folder, 'x.jsonl');
  fs.writeFileSync(file, `not json\n${line({ type: 'user' })}${line(clearRow('x', 'S', { uuid: 7 }))}${line(clearRow('x', 'other'))}`);
  assert.deepEqual(readClearSignals(file), { cleared: true, launchId: 'S', commandUuid: 'u-clear', copied: false });
  assert.deepEqual(readClearSignals(`${file}.gone`), { cleared: false, launchId: null, commandUuid: null, copied: false });
  fs.writeFileSync(file, line(clearRow('x', null, { uuid: undefined })));
  assert.deepEqual(readClearSignals(file), { cleared: true, launchId: null, commandUuid: null, copied: false });
  assert.equal(holdsRow([`${file}.gone`, file], 'u-clear'), false);
  fs.writeFileSync(file, line({ uuid: 'u-clear' }));
  assert.equal(holdsRow([`${file}.gone`, file], 'u-clear'), true);
});

test('a /clear whose row has no id cannot be told from a copy, and is followed', (t) => {
  const a = app(t, [['s', 'S', {}]]);
  a.write('N', clearRow('N', 'S', { uuid: undefined }));
  a.detect();
  assert.equal(a.sessions.s.realSessionId, 'N');
});
