// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// src/main/session-transitions.ts where test/session-transitions.test.js does not go: a new transcript that cannot be read,
// the sessions a fork is looked for in that are skipped (said in the log), and an empty transcript that is an hour old.
const srcPaths = require('../testing/paths');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const transitions = require(srcPaths.file('session-transitions'));

function setup(sessionExtra = {}) {
  const projectsDir = fs.mkdtempSync(path.join(os.tmpdir(), 'axiboard-transitions-cov-'));
  const folder = '-Users-demo-app';
  fs.mkdirSync(path.join(projectsDir, folder));
  const session = { exited: false, isPlainTerminal: false, projectFolder: folder, knownJsonlFiles: new Set(), ...sessionExtra };
  const logged = [];
  transitions.init({
    PROJECTS_DIR: projectsDir, activeSessions: new Map([['launch-key', session]]),
    log: { info: (...args) => logged.push(args.join(' ')), debug() {}, error() {} },
    rekeyMcpServer() {},
  });
  const file = (name) => path.join(projectsDir, folder, `${name}.jsonl`);
  return { session, logged, folder, file, cleanup: () => fs.rmSync(projectsDir, { recursive: true, force: true }) };
}

test('a transcript that is not JSON tells nothing: it is not taken for any transition', () => {
  const t = setup();
  try {
    fs.writeFileSync(t.file('broken'), 'this is not json\n');
    transitions.detectSessionTransitions(t.folder);
    assert.equal(t.session.realSessionId, undefined);
    assert.ok(!t.logged.some((line) => line.includes('archiving')), 'a young file is only waited for');
  } finally { t.cleanup(); }
});

test('an empty transcript that is more than an hour old is archived, not waited for', () => {
  const t = setup();
  try {
    fs.writeFileSync(t.file('old'), '\n');
    const longAgo = new Date(Date.now() - 2 * 3600 * 1000);
    fs.utimesSync(t.file('old'), longAgo, longAgo);
    transitions.detectSessionTransitions(t.folder);
    assert.ok(t.logged.some((line) => line.includes('archiving stale empty file=old')));
  } finally { t.cleanup(); }
});

test('a fork that is not looked for here, for a reason, is said in the log: no list of known files yet, or another folder', () => {
  const noKnown = setup({ forkFrom: 'source', knownJsonlFiles: undefined });
  try {
    transitions.detectSessionTransitions(noKnown.folder);
    assert.ok(noKnown.logged.some((line) => line.includes('skipped session=launch-key forkFrom=source reason=noKnown')));
  } finally { noKnown.cleanup(); }

  const elsewhere = setup({ forkFrom: 'source', projectFolder: '-Users-demo-other' });
  try {
    transitions.detectSessionTransitions(elsewhere.folder);
    assert.ok(elsewhere.logged.some((line) => line.includes('reason=folderMismatch(-Users-demo-other vs -Users-demo-app)')));
  } finally { elsewhere.cleanup(); }

  const plain = setup({ projectFolder: '-Users-demo-other' });
  try {
    transitions.detectSessionTransitions(plain.folder);
    assert.deepEqual(plain.logged, [], 'a session that is not a fork says nothing');
  } finally { plain.cleanup(); }
});
