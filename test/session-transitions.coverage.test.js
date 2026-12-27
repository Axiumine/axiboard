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

function setup(sessionExtra = {}, ctxExtra = {}) {
  const projectsDir = fs.mkdtempSync(path.join(os.tmpdir(), 'axiboard-transitions-cov-'));
  const folder = '-Users-demo-app';
  fs.mkdirSync(path.join(projectsDir, folder));
  const session = { exited: false, isPlainTerminal: false, projectFolder: folder, knownJsonlFiles: new Set(), ...sessionExtra };
  const logged = [];
  transitions.init({
    PROJECTS_DIR: projectsDir,
    activeSessions: new Map([['launch-key', session]]),
    log: { info: (...args) => logged.push(args.join(' ')), debug() {}, error() {} },
    rekeyMcpServer() {},
    ...ctxExtra,
  });
  const file = (name) => path.join(projectsDir, folder, `${name}.jsonl`);
  const write = (name, ...rows) => fs.writeFileSync(file(name), rows.map((row) => `${JSON.stringify(row)}\n`).join(''));
  return { session, logged, write, folder, file, cleanup: () => fs.rmSync(projectsDir, { recursive: true, force: true }) };
}

test('a transcript that is not JSON tells nothing: it is not taken for any transition', () => {
  const t = setup();
  try {
    fs.writeFileSync(t.file('broken'), 'this is not json\n');
    transitions.detectSessionTransitions(t.folder);
    assert.equal(t.session.realSessionId, undefined);
    assert.ok(!t.logged.some((line) => line.includes('archiving')), 'a young file is only waited for');
  } finally {
    t.cleanup();
  }
});

test('an empty transcript that is more than an hour old is archived, not waited for', () => {
  const t = setup();
  try {
    fs.writeFileSync(t.file('old'), '\n');
    const longAgo = new Date(Date.now() - 2 * 3600 * 1000);
    fs.utimesSync(t.file('old'), longAgo, longAgo);
    transitions.detectSessionTransitions(t.folder);
    assert.ok(t.logged.some((line) => line.includes('archiving stale empty file=old')));
  } finally {
    t.cleanup();
  }
});

test('a fork that is not looked for here, for a reason, is said in the log: no list of known files yet, or another folder', () => {
  const noKnown = setup({ forkFrom: 'source', knownJsonlFiles: undefined });
  try {
    transitions.detectSessionTransitions(noKnown.folder);
    assert.ok(noKnown.logged.some((line) => line.includes('skipped session=launch-key forkFrom=source reason=noKnown')));
  } finally {
    noKnown.cleanup();
  }

  const elsewhere = setup({ forkFrom: 'source', projectFolder: '-Users-demo-other' });
  try {
    transitions.detectSessionTransitions(elsewhere.folder);
    assert.ok(elsewhere.logged.some((line) => line.includes('reason=folderMismatch(-Users-demo-other vs -Users-demo-app)')));
  } finally {
    elsewhere.cleanup();
  }

  const plain = setup({ projectFolder: '-Users-demo-other' });
  try {
    transitions.detectSessionTransitions(plain.folder);
    assert.deepEqual(plain.logged, [], 'a session that is not a fork says nothing');
  } finally {
    plain.cleanup();
  }
});

test('a folder that cannot be read is left alone', () => {
  const t = setup();
  try {
    t.session.knownJsonlFiles = new Set(['old.jsonl']);
    assert.doesNotThrow(() => transitions.detectSessionTransitions('-Users-demo-missing'));
    assert.deepEqual([...t.session.knownJsonlFiles], ['old.jsonl']);
    assert.equal(t.session.realSessionId, undefined);
  } finally {
    t.cleanup();
  }
});

test("a transcript that cannot be read or stat'ed yet is waited for, not archived", { skip: process.platform === 'win32' && 'links are different there' }, () => {
  const t = setup();
  try {
    fs.symlinkSync(path.join(t.file('nowhere')), t.file('dangling'));
    transitions.detectSessionTransitions(t.folder);
    assert.ok(!t.session.knownJsonlFiles.has('dangling.jsonl'), 'it is looked at again next time');
    assert.ok(!t.logged.some((line) => line.includes('archiving')));
  } finally {
    t.cleanup();
  }
});

test('what a new transcript says is in the debug log, with null for what it does not say', () => {
  const debug = [];
  const t = setup({}, { log: { info() {}, debug: (...args) => debug.push(args.join(' ')), error() {} } });
  try {
    t.write('named', { type: 'user', sessionId: 'parent', slug: 'calm-river', forkedFrom: { sessionId: 'other' }, message: 'hi' });
    t.write('planned', { type: 'user', planContent: 'the plan', message: 'hi' });
    transitions.detectSessionTransitions(t.folder);
    assert.ok(debug.some((line) => line.includes('newFile=named signals={"forkedFrom":"other","parentSessionId":"parent","slug":"calm-river"}')));
    assert.ok(debug.some((line) => line.includes('newFile=planned signals={"forkedFrom":null,"parentSessionId":null,"slug":null}')));
    assert.equal(t.session.realSessionId, undefined);
  } finally {
    t.cleanup();
  }
});

const WAITING = { forkFrom: 'source', pendingLaunch: { forkFrom: 'source', spawnedAt: 0 } };

test("a fork that waits for its id takes a transcript whose rows name its source, unless it is the source's own", () => {
  const t = setup(WAITING);
  try {
    t.write('source', { type: 'user', sessionId: 'source', message: 'hi' });
    transitions.detectSessionTransitions(t.folder);
    assert.equal(t.session.realSessionId, undefined, "the source's own transcript is not the fork's");
    assert.ok(t.logged.some((line) => line.includes('NO MATCH for newFile=source')));
    t.write('fork', { type: 'user', sessionId: 'source', message: 'hi' });
    transitions.detectSessionTransitions(t.folder);
    assert.equal(t.session.realSessionId, 'fork');
  } finally {
    t.cleanup();
  }
});

test('a plan-accept is not made when the transcripts cannot be dated', (t) => {
  const s = setup();
  try {
    s.write('launch-key', { type: 'assistant', slug: 'calm-river', message: 'ExitPlanMode' });
    s.session.knownJsonlFiles = new Set(['launch-key.jsonl']);
    s.write('accepted', { type: 'user', slug: 'calm-river', planContent: 'the plan', message: 'hi' });
    const real = fs.statSync;
    t.mock.method(fs, 'statSync', (file, ...rest) => {
      if (String(file).endsWith('accepted.jsonl')) throw Object.assign(new Error('gone'), { code: 'ENOENT' });
      return real(file, ...rest);
    });
    transitions.detectSessionTransitions(s.folder);
    assert.equal(s.session.realSessionId, undefined);
  } finally {
    s.cleanup();
  }
});

test('a session whose filing cannot be copied still changes id, and the failure is logged when the log can say so', () => {
  for (const canSay of [true, false]) {
    const errors = [];
    const log = canSay ? { info() {}, debug() {}, error: (...args) => errors.push(args[0]) } : { info() {}, debug() {} };
    const t = setup(WAITING, {
      log,
      copySessionAssignment() {
        throw new Error('database is locked');
      },
    });
    try {
      t.write('fork', { type: 'user', sessionId: 'source', message: 'hi' });
      transitions.detectSessionTransitions(t.folder);
      assert.equal(t.session.realSessionId, 'fork');
      assert.deepEqual(errors, canSay ? ['[session-transition] assignment copy failed'] : []);
    } finally {
      t.cleanup();
    }
  }
});
