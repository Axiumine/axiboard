// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// More parts of the cases of session-tools.test.js: herdr-core, two sessions of one id, the quit, and where a token is.
// Like those of session-tools-cases.js, they run under Electron and use only what they are given, `assert` and Node.

const assert = require('node:assert/strict');

// --- herdr-core ---

/** A launch that herdr-core fails once the app has it: nothing of it stays, and no token is shown. */
async function failsLaterInHerdr({ world, app, fails }, runtime, had) {
  const id = `${runtime}-${had ? 'resumed' : 'new'}`;
  if (had) world.index(id, runtime);
  const tokens = [...(had ? [app.tokens.issue(id)] : [])];
  const { issue } = app.tokens;
  app.tokens.issue = (sessionId) => {
    const token = issue(sessionId);
    tokens.push(token);
    return token;
  };
  fails.run = true;
  assert.equal((await app.open(id, { runtime, isNew: !had })).ok, true, 'the launch does not know yet');
  fails.run = false;
  app.tokens.issue = issue;
  await world.until(() => !app.activeSessions.has(id), 'it ends');
  assert.equal(tokens.length, had ? 2 : 1);
  assert.deepEqual([world.files(), world.hashOf(id), await world.settledLocks([]), world.hashes()], [[], null, [], 0], id);
  for (const token of tokens) assert.equal(app.tokens.resolve(token), null, id);
  const said = app.events
    .filter(([channel]) => channel === 'terminal-data')
    .flatMap(([, args]) => args)
    .join('');
  assert.match(said, /could not start this terminal in herdr-core: cannot run/);
  for (const token of tokens) assert.equal(app.shown().includes(token), false, id);
  assert.ok(app.events.some(([channel, args]) => channel === 'process-exited' && args[0] === id));
}

/** A terminal that cannot be attached: what stays of the session is what the error says it may still need. */
async function failedAttach({ world, app, fails }, { runtime, kind, stays }) {
  const id = `${runtime}-${kind}`;
  const locksBefore = world.locks().length;
  fails.attach = kind;
  await app.open(id, { runtime });
  fails.attach = null;
  await world.until(() => !app.activeSessions.has(id), 'it ends');
  assert.deepEqual(
    world.files().filter((name) => name.startsWith(id)),
    stays && runtime === 'claude' ? [`${id}.json`] : [],
    id,
  );
  assert.equal(world.hashOf(id) !== null, stays, id);
  // So does its IDE server in the bridge: the next start picks it up, or closes it.
  const ideServers = locksBefore + (stays && runtime === 'claude' ? 1 : 0);
  await world.until(() => world.locks().length === ideServers, 'the lock files').catch(() => {});
  assert.equal(world.locks().length, ideServers, id);
}

// --- Two sessions of one id ---

/** The session a CLI's tools say it is. */
async function callsAs(world, cli) {
  return (await world.use(cli, 'list_sessions'))[0]?.sessionId;
}

/** One of the two ends: its file and its token go, the other's stay, and it still calls as itself. */
async function oneOfTwoEnds(world, app, { oldFirst, id, old, renewed, oldFile, newFile, label }) {
  const [ends, stays, endsFile, staysFile] = oldFirst ? [`${id}-branch`, renewed, oldFile, newFile] : [id, old, newFile, oldFile];
  await app.exit(ends);
  assert.deepEqual([world.fs.existsSync(endsFile), world.fs.existsSync(staysFile), world.hashes()], [false, true, 1], label);
  assert.equal(await callsAs(world, stays), oldFirst ? id : `${id}-branch`, label);
  assert.deepEqual(app.errors, [], label);
  const rest = [...world.terminals];
  for (const { address } of rest) await app.endTerminal(address);
  await app.crash();
  world.fs.rmSync(world.mcpDir, { recursive: true });
  world.db.clearControlTokenHashes();
}

// --- The last window, and the quit ---

/** An exit that comes once the database is closed, another program's file in the way of the clean-up: nothing is done twice. */
function exitsAfterTheQuit(world, exit, label) {
  const { db } = world;
  const { clearControlTokenHash } = db;
  let clears = 0;
  db.clearControlTokenHash = () => {
    clears += 1;
    throw new TypeError('The database connection is not open');
  };
  world.fs.writeFileSync(world.path.join(world.mcpDir, 's0.json'), 'a newer one');
  exit();
  db.clearControlTokenHash = clearControlTokenHash;
  assert.deepEqual([clears, world.files()], [0, ['s0.json']], `${label}: nothing is cleaned up twice`);
  world.fs.rmSync(world.path.join(world.mcpDir, 's0.json'));
}

/** `count` sessions stopped with the last window, whose exit comes `when`: the quit cleans up each once. */
async function stoppedWithLastWindow(world, { platform, count, when, label }) {
  const kinds = [{}, { runtime: 'codex' }, { mcpEmulation: false }];
  const left = async () => [world.files(), world.hashes(), await world.settledLocks([])];
  const app = await world.start({ engine: 'missing', platform });
  const ids = Array.from({ length: count }, (_, i) => `s${i}`);
  for (const [i, id] of ids.entries()) assert.equal((await app.open(id, kinds[i])).ok, true, label);
  const tokens = ids.map((id, i) => app.started[i].env[world.tokenVars(app.started[i].env)[0]] ?? world.fileToken(`${id}.json`));
  assert.deepEqual(
    tokens.map((token) => app.tokens.resolve(token)),
    ids,
    label,
  );
  const ptys = ids.map((id) => app.ptyOf(id));
  const exit = () => {
    for (const pty of ptys) pty.exit({ exitCode: 0, signal: 1 });
  };

  if (when === 'during the quit') app.hooks = { quitting: exit };
  app.closeLastWindow(when === 'before the quit' ? exit : undefined);
  assert.deepEqual(
    ptys.map((pty) => pty.kills),
    ids.map(() => 1),
    label,
  );
  assert.equal(app.quits, platform === 'darwin' ? 0 : 1, label);
  // On macOS the app stays. The user quits it, or an update closes the window and then quits.
  if (platform === 'darwin') app.beginQuit();
  assert.deepEqual(await left(), [[], 0, []], label);
  assert.deepEqual(
    tokens.map((token) => app.tokens.resolve(token)),
    ids.map(() => null),
    label,
  );

  // By now the database is closed, and another program may have put a file there.
  if (when === 'after the quit') exitsAfterTheQuit(world, exit, label);
  assert.deepEqual(app.errors, [], label);
  await app.crash();
  assert.deepEqual(await left(), [[], 0, []], label);
}

/** Later exits find nothing to do, also where another process has their names and tokens by now. */
function lateExitsDoNothing(world, { runtime, id, when, exit, againPty, label }) {
  const { db, fs, path, mcpDir } = world;
  if (runtime === 'claude') for (const name of [`${id}.json`, 'other.json']) fs.writeFileSync(path.join(mcpDir, name), name);
  db.setControlTokenHash(id, 'a newer one');
  if (when === 'after the quit') exit();
  againPty.exit({ exitCode: 0, signal: 1 });
  assert.deepEqual([world.files(), world.hashOf(id)], [runtime === 'claude' ? [`${id}.json`, 'other.json'] : [], 'a newer one'], label);
  db.setControlTokenHash(id, null);
  fs.rmSync(mcpDir, { recursive: true, force: true });
}

/** A session started again before its first process's exit, then a quit: both are cleaned up, each once. */
async function startedAgainThenQuit(world, { runtime, id, when, closedAgain, label }) {
  const app = await world.start({ engine: 'missing', platform: 'darwin' });
  const first = await app.cli(id, { runtime });
  const firstPty = app.ptyOf(id);
  const waiting = () => app.read('stoppedSessions.size');
  app.activeSessions.set('ended', { exited: true, pty: {} });
  app.closeLastWindow();
  assert.deepEqual([waiting(), app.activeSessions.size], [1, 0], `${label}: the one whose exit is still to come`);
  app.reopenWindow();
  world.index(id, runtime);
  const again = await app.cli(id, { isNew: false });
  const againPty = app.ptyOf(id);
  assert.equal(await world.ask(first, 'tools/list'), 401, label);
  assert.equal((await world.use(again, 'list_projects')).length, 1, label);
  assert.equal(world.files().length, runtime === 'claude' ? 2 : 0, label);

  const exit = () => firstPty.exit({ exitCode: 0, signal: 1 });
  if (when === 'before the quit') {
    exit();
    assert.equal(waiting(), 0, label);
    // The exit is the first one's: the other still works.
    assert.equal((await world.use(again, 'list_projects')).length, 1, label);
    assert.deepEqual([world.files().length, world.hashes()], [runtime === 'claude' ? 1 : 0, 1], label);
  }
  if (when === 'during the quit') app.hooks = { quitting: exit };
  if (closedAgain) app.closeLastWindow();
  app.beginQuit();
  assert.deepEqual([world.files(), world.hashes(), await world.settledLocks([]), waiting()], [[], 0, [], 0], label);

  lateExitsDoNothing(world, { runtime, id, when, exit, againPty, label });
  assert.deepEqual(app.errors, [], label);
  await app.crash();
}

// --- Nothing leaks ---

/** Every session opened again, the Claude ones given a new id then. */
async function openEachAgain(app) {
  for (const id of [...app.activeSessions.keys()]) {
    // A terminal that is open again is told nothing more.
    await app.open(id, { isNew: false });
    if (id.includes('claude')) app.changeId(id, `${id}-new`);
  }
}

/** A launch of each CLI that fails with an error that quotes all it was started with. */
async function failToSpawn(app, engine) {
  app.hooks = {
    spawn(_file, _args, options) {
      throw new Error(JSON.stringify(options));
    },
  };
  for (const runtime of ['claude', 'codex']) assert.equal((await app.open(`${engine}-failed-${runtime}`, { runtime })).ok, false);
  app.hooks = {};
}

/** A token is where its own CLI finds it: in its file (Claude) or in its environment (Codex), and nowhere else. */
function onlyItsCliHasIt(world, app, [token, id], shown) {
  const failed = id.includes('failed');
  const started = app.started.find(({ labels }) => [labels.sid, labels.launchId].includes(id));
  assert.equal(!started, failed, id);
  const runtime = started?.labels.runtime;
  assert.equal(shown.includes(token), false, id);
  assert.deepEqual(world.filesWith(token), runtime === 'claude' ? [`${id}.json`] : [], id);
  assert.deepEqual(
    app.started.filter((one) => JSON.stringify(one).includes(token)).map((one) => one.labels.sid),
    runtime === 'codex' ? [id] : [],
    id,
  );
  if (runtime === 'codex')
    assert.deepEqual(
      Object.entries(started.env).filter(([, value]) => value.includes(token)),
      [[world.tokenVars(started.env)[0], token]],
    );
}

function onlyTheStartHasTokens(app, tokens) {
  for (const token of tokens.keys()) {
    assert.ok(app.core.calls.filter((call) => JSON.stringify(call).includes(token)).every((call) => call.method === 'terminal.run'));
  }
}

module.exports = {
  failsLaterInHerdr,
  failedAttach,
  callsAs,
  oneOfTwoEnds,
  stoppedWithLastWindow,
  startedAgainThenQuit,
  openEachAgain,
  failToSpawn,
  onlyItsCliHasIt,
  onlyTheStartHasTokens,
};
