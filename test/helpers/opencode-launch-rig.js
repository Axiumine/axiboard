// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The fake OpenCode, the folders and the launch script that test/opencode-launch*.test.js runs.
const srcPaths = require('../../testing/paths');
const { spawn } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const launch = require(srcPaths.file('opencode-launch'));

const { SCRIPT, ensureWrapper, createLaunchFolder, removeLaunchFolder, canUseScript, launchCommand, prepareOpencodeLaunch, NOT_STARTED } = launch;
const onPosix = { skip: process.platform === 'win32' && 'it needs /bin/sh' };

function tempDir(t) {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'oc-launch-')));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
}

/** A fake `opencode` that writes what it was asked to $FAKE_LOG, one JSON line each. */
function fakeOpencode(dir) {
  const file = path.join(dir, 'bin', 'opencode');
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(
    file,
    `#!${process.execPath}
const fs = require('fs');
const args = process.argv.slice(2);
const log = entry => fs.appendFileSync(process.env.FAKE_LOG, JSON.stringify({ ...entry, at: Date.now() }) + '\\n');
// As OpenCode 2.4.1 and 2.4.3 do with FORCE_COLOR, even into a pipe (FAKE_ALWAYS_COLOR: whatever the environment says).
const colour = !!process.env.FAKE_ALWAYS_COLOR || (!!process.env.FORCE_COLOR && process.env.FORCE_COLOR !== '0' && !process.env.NO_COLOR);
const bold = text => (colour ? '\\x1b[1m' + text + '\\x1b[0m' : text);
if (args[0] === '--version') {
  const version = process.env.FAKE_VERSION ?? '2.4.1';
  if (process.env.FAKE_VERSION_HANGS) setInterval(() => {}, 1000);
  else { fs.writeSync(1, (colour ? bold('opencode') + ' \\x1b[2mv\\x1b[0m' + bold(version) : version) + '\\n'); process.exit(0); }
} else if (args[0] === 'service') {
  log({ service: args.slice(1), mark: process.env.MARK ?? null, stdin: (() => { try { return fs.readFileSync(0, 'utf8'); } catch { return 'closed'; } })(),
    colourEnv: [process.env.FORCE_COLOR ?? null, process.env.NO_COLOR ?? null] });
  if (args[1] === 'get') fs.writeSync(1, bold(process.env.FAKE_DISABLED ?? 'false') + '\\n');
  const hangs = args[1] === 'start' ? process.env.FAKE_START_HANGS : process.env.FAKE_GET_HANGS;
  const status = args[1] === 'start' ? process.env.FAKE_START_STATUS : process.env.FAKE_GET_STATUS;
  if (hangs) setInterval(() => {}, 1000);
  else process.exit(Number(status ?? 0));
} else {
  log({ tui: args, mark: process.env.MARK ?? null });
  if (process.env.FAKE_SIGNAL) process.kill(process.pid, process.env.FAKE_SIGNAL);
  else process.exit(Number(process.env.FAKE_EXIT ?? 0));
}
`,
    { mode: 0o755 },
  );
  return file;
}

function readLog(file) {
  if (!fs.existsSync(file)) return [];
  return fs
    .readFileSync(file, 'utf8')
    .split('\n')
    .filter(Boolean)
    .map((line) => JSON.parse(line));
}

/** A launch folder and the script, as the app makes them, and an environment for the fake. */
function setUp(t, { env = {} } = {}) {
  const dir = tempDir(t);
  const opencode = fakeOpencode(dir);
  const launchDir = path.join(dir, 'data', 'opencode-launch');
  const script = ensureWrapper(launchDir);
  const folder = createLaunchFolder(launchDir);
  const logFile = path.join(dir, 'log');
  return {
    dir,
    opencode,
    script,
    folder,
    logFile,
    launchDir,
    env: { PATH: `${path.dirname(opencode)}:/usr/bin:/bin`, HOME: path.join(dir, 'home'), FAKE_LOG: logFile, ...env },
    log: () => readLog(logFile),
  };
}

/** Run the script as the command of a session does, by `shell`. Resolves { code, signal, stdout, stderr, ms }. */
function runScript(shell, setup, { mode = 'optional', args = ['--session', 'ses_a'], env = {} } = {}) {
  return new Promise((resolve, reject) => {
    const started = Date.now();
    const child = spawn(shell, [setup.script, setup.folder, mode, 'opencode', ...args], {
      env: { ...setup.env, ...env },
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    let [stdout, stderr] = ['', ''];
    child.stdout.on('data', (chunk) => {
      stdout += chunk;
    });
    child.stderr.on('data', (chunk) => {
      stderr += chunk;
    });
    const limit = setTimeout(() => {
      child.kill('SIGKILL');
      reject(new Error(`not in time: ${stderr}`));
    }, 60_000);
    child.on('exit', (code, signal) => {
      clearTimeout(limit);
      const stateFile = path.join(setup.folder, 'state');
      const stateAt = fs.existsSync(stateFile) ? fs.statSync(stateFile).mtimeMs : null;
      resolve({ code, signal, stdout, stderr, started, ended: Date.now(), stateAt });
    });
  });
}

module.exports = {
  SCRIPT,
  ensureWrapper,
  createLaunchFolder,
  removeLaunchFolder,
  canUseScript,
  launchCommand,
  prepareOpencodeLaunch,
  NOT_STARTED,
  onPosix,
  tempDir,
  fakeOpencode,
  setUp,
  runScript,
};
