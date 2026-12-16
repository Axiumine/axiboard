// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// scripts/profile-indexing.js: the benchmark of the session indexing, run as
// a command on an empty projects folder, with a data folder and a home folder
// made for the run (the script refuses to run without an isolated data folder).
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { runScript } = require('../testing/script-runner');

const SCRIPT = path.join(__dirname, '..', 'scripts', 'profile-indexing.js');
const REPORT_KEYS = ['mode', 'elapsedMs', 'heartbeatMaxMs', 'ticks', 'eventLoopMaxMs', 'eventLoopP99Ms', 'mainEventLoopUtilization', 'averageCpuCores', 'rssMB', 'sessions'];

/** The script run in a data folder and a home folder of its own. */
function profile(args, { preload = '', env = {}, data = true } = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'profile-cov-'));
  try {
    const home = path.join(dir, 'home');
    fs.mkdirSync(path.join(home, '.claude', 'projects'), { recursive: true });
    return runScript({
      script: SCRIPT,
      args,
      preload,
      writes: false,
      electron: true,
      env: { HOME: home, USERPROFILE: home, AXIBOARD_DATA_DIR: data ? path.join(dir, 'data') : undefined, ...env },
    });
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

const report = (result) => JSON.parse(result.stdout.trim().split('\n').at(-1));

test('without an isolated data folder the script refuses to run', () => {
  const run = profile([], { data: false, env: { AXIBOARD_DATA_DIR: '' } });
  assert.equal(run.status, 1);
  assert.match(run.stderr, /Set an isolated AXIBOARD_DATA_DIR/);
});

test('the default mode populates the index with the worker, and the numbers are reported as JSON', () => {
  const run = profile([]);
  assert.equal(run.status, 0, run.stderr);
  const result = report(run);
  assert.deepEqual(Object.keys(result), REPORT_KEYS);
  assert.equal(result.mode, 'worker');
  assert.equal(result.sessions, 0);
  assert.ok(result.elapsedMs >= 0 && result.rssMB > 0);
});

test('warm reconciles an index that is there, and the write probe adds the slowest write to the report', () => {
  const run = profile(['warm'], {
    env: { AXIBOARD_PROFILE_WRITES: '1' },
    // The probe is every 200 ms: made every 2 ms, it runs inside the short job.
    preload: `
const setInterval_ = global.setInterval;
global.setInterval = (fn, ms, ...rest) => setInterval_(fn, ms === 200 ? 2 : ms, ...rest);
`,
  });
  assert.equal(run.status, 0, run.stderr);
  const result = report(run);
  assert.equal(result.mode, 'warm');
  assert.equal(typeof result.dbWriteMaxMs, 'number');
});

test('without tsx loaded the script starts itself again with it, and passes on the mode', () => {
  const run = profile(['warm'], { env: { NODE_OPTIONS: '' } });
  assert.equal(run.status, 0, run.stderr);
  assert.equal(report(run).mode, 'warm');
});

test('when the run it started again is killed by a signal, it has no exit code to pass on and ends with 1', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'profile-kill-'));
  try {
    const kill = path.join(dir, 'kill.cjs');
    fs.writeFileSync(kill, "if (process.env.AXIBOARD_PROFILE_TSX) process.kill(process.pid, 'SIGKILL');\n");
    const run = profile(['warm'], { env: { NODE_OPTIONS: `--require ${kill}` } });
    assert.equal(run.status, 1);
    assert.equal(run.stdout, '');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('an error of the indexer, or a result with an error, stops the run with its message', () => {
  const stub = (body) => `
const Module = require('node:module');
const load = Module._load;
Module._load = function (request, ...rest) {
  const loaded = load.call(this, request, ...rest);
  if (!String(request).endsWith('session-indexer')) return loaded;
  return { SessionIndexer: class { constructor(options) { this.options = options; } ${body} async close() {} } };
};
`;
  const reported = profile([], { preload: stub('async populate() { return { error: "disk full" }; }') });
  assert.equal(reported.status, 1);
  assert.match(reported.stderr, /Error: disk full/);
  const thrown = profile(['warm'], { preload: stub('async reconcile() { this.options.onError("worker died"); return {}; }') });
  assert.equal(thrown.status, 1);
  assert.match(thrown.stderr, /Error: worker died/);
});

test('the baseline loads the session cache committed at HEAD, as TypeScript or as plain JavaScript, and stops when there is none', () => {
  const git = (answer) => `
const cp = require('node:child_process');
cp.execFileSync = (command, args) => ${answer};
`;
  const none = profile(['baseline'], { preload: git('{ throw new Error("not in git"); }') });
  assert.equal(none.status, 1);
  assert.match(none.stderr, /No session-cache\.ts or session-cache\.js at HEAD/);
  const legacy = `
exports.init = (context) => { exports.context = context; };
exports.populateCacheViaWorker = () => {
  if (exports.context.getMainWindow() !== null) throw new Error('a window');
  exports.context.log.info('reading');
  exports.context.log.info('(done) Indexed 0 sessions');
};
exports.reconcileCacheFromFilesystem = async () => {};
`;
  const js = profile(['baseline'], { preload: git(`{ if (args[1].endsWith('session-cache.ts')) throw new Error('no ts'); return ${JSON.stringify(legacy)}; }`) });
  assert.equal(js.status, 0, js.stderr);
  assert.equal(report(js).mode, 'baseline');
  const typed = JSON.stringify(legacy + '\nconst typed: number = 1;\n');
  const ts = profile(['baseline'], { preload: git(`{ if (!args[1].endsWith('session-cache.ts')) throw new Error('no js'); return ${typed}; }`) });
  assert.equal(ts.status, 0, ts.stderr);
  assert.equal(report(ts).mode, 'baseline');
});
