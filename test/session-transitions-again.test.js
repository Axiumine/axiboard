// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A Claude session that changes id more than once in the same CLI (session-transitions.ts).
const srcPaths = require('../testing/paths');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const transitions = require(srcPaths.file('session-transitions'));
const { addSink } = require(srcPaths.file('broadcast'));

const FOLDER = '-Users-demo-app';
/** /branch inside the CLI: a user row at once, with the immediate source as forkedFrom. */
const branchOf = (id, source) => [{ type: 'user', sessionId: id, forkedFrom: { sessionId: source }, message: 'hi' }];

test('a second /branch in the same session is followed too', (t) => {
  const projectsDir = fs.mkdtempSync(path.join(os.tmpdir(), 'axiboard-transitions-'));
  t.after(() => fs.rmSync(projectsDir, { recursive: true, force: true }));
  fs.mkdirSync(path.join(projectsDir, FOLDER));
  const write = (id, entries) => fs.writeFileSync(path.join(projectsDir, FOLDER, `${id}.jsonl`), entries.map((entry) => `${JSON.stringify(entry)}\n`).join(''));
  write('source', [{ type: 'user', sessionId: 'source', message: 'hi' }]);
  const session = { exited: false, isPlainTerminal: false, projectFolder: FOLDER, knownJsonlFiles: new Set(['source.jsonl']) };
  const activeSessions = new Map([['source', session]]);
  const events = [];
  t.after(addSink((channel, args) => events.push([channel, ...args])));
  transitions.init({ PROJECTS_DIR: projectsDir, activeSessions, log: { info() {}, debug() {} }, rekeyMcpServer() {} });

  write('first', branchOf('first', 'source'));
  transitions.detectSessionTransitions(FOLDER);
  write('second', branchOf('second', 'first'));
  transitions.detectSessionTransitions(FOLDER);

  assert.equal(session.realSessionId, 'second');
  assert.deepEqual([...activeSessions.keys()], ['second']);
  assert.deepEqual(events, [
    ['session-forked', 'source', 'first'],
    ['session-forked', 'first', 'second'],
  ]);
});

test('a session the launch matcher gave its id keeps its launch key, and is left alone', (t) => {
  const projectsDir = fs.mkdtempSync(path.join(os.tmpdir(), 'axiboard-transitions-'));
  t.after(() => fs.rmSync(projectsDir, { recursive: true, force: true }));
  fs.mkdirSync(path.join(projectsDir, FOLDER));
  fs.writeFileSync(path.join(projectsDir, FOLDER, 'branch.jsonl'), `${JSON.stringify(branchOf('branch', 'launch')[0])}\n`);
  const session = { exited: false, isPlainTerminal: false, projectFolder: FOLDER, knownJsonlFiles: new Set(), realSessionId: 'real' };
  const activeSessions = new Map([['launch', session]]);
  transitions.init({ PROJECTS_DIR: projectsDir, activeSessions, log: { info() {}, debug() {} }, rekeyMcpServer() {} });
  transitions.detectSessionTransitions(FOLDER);
  assert.deepEqual([[...activeSessions.keys()], session.realSessionId], [['launch'], 'real']);
});
