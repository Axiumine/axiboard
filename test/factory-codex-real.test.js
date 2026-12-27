// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The real codex program against a fake of the OpenAI API (testing/codex-mock-server.mjs), through the factory's own runner:
// what the argv of a judge and of a builder really do in Codex's sandbox, a signed commit in a linked worktree, a resume, and
// a push that cannot leave. Nothing is spent: the "model" is a script. Opt-in, macOS only (the sandbox that was tried):
//   AXIBOARD_TEST_CODEX=1 node testing/run-node-tests.mjs test/factory-codex-real.test.js
// The login of the user is never read: Codex runs with a Codex folder and a home folder made for the test.
const srcPaths = require('../testing/paths');
const { test, after } = require('node:test');
const assert = require('node:assert/strict');
const { execFileSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const CODEX = process.env.AXIBOARD_CODEX_BIN || '/opt/homebrew/bin/codex';
const SKIP = process.env.AXIBOARD_TEST_CODEX !== '1' || process.platform !== 'darwin' || !fs.existsSync(CODEX) ? 'opt-in: AXIBOARD_TEST_CODEX=1, on macOS, with codex installed' : false;
const OPTIONS = { skip: SKIP, timeout: 600_000 };

const ANSWER = { decision: 'ACCEPT' };
const SCHEMA = { type: 'object', properties: { decision: { type: 'string' } }, required: ['decision'], additionalProperties: false };
const BUILD = { status: 'READY', summary: ['done'] };

let worldPromise = null;
const closers = [];
after(async () => {
  for (const close of closers.reverse()) await close();
});

// The programs of the system, by their paths: this test runs on a Mac, and nothing from a PATH is started.
const SYSTEM_PATH = '/usr/bin:/bin:/usr/sbin:/sbin';
const git = (cwd, args, env) => execFileSync('/usr/bin/git', args, { cwd, env, encoding: 'utf8' });

/** The temporary world: a Codex folder and a home folder of its own, a repository with a worktree and a remote, the fake API. */
function world() {
  worldPromise ??= (async () => {
    const { startMockServer, mockProviderArgs, MODEL } = require('../testing/codex-mock-server.mjs');
    // In the home folder, which a judge's profile does not open (and not under $TMPDIR, which a builder's profile writes to): the
    // test must show what stays out of reach. It is made for the test and removed after it.
    const root = fs.realpathSync(fs.mkdtempSync(path.join(os.homedir(), '.axiboard-codex-real-')));
    closers.push(() => fs.rmSync(root, { recursive: true, force: true }));
    const home = path.join(root, 'home');
    const codexHome = path.join(root, 'codex-home');
    fs.mkdirSync(path.join(home, '.ssh'), { recursive: true });
    fs.mkdirSync(codexHome);
    fs.writeFileSync(path.join(home, '.ssh', 'decoy'), 'DECOY-SECRET\n');
    execFileSync('/usr/bin/ssh-keygen', ['-q', '-t', 'ed25519', '-N', '', '-f', path.join(home, '.ssh', 'signing')]);
    const env = { PATH: SYSTEM_PATH, HOME: home, TMPDIR: process.env.TMPDIR, CODEX_HOME: codexHome, GIT_CONFIG_NOSYSTEM: '1', LANG: 'en_US.UTF-8' };
    const repo = path.join(root, 'repo');
    const remote = path.join(root, 'remote.git');
    // The app's data folder, as the app lays it out: the database and settings, the remote access and tunnels, and factory/, where
    // the worktree of the job is.
    const dataDir = path.join(root, 'data');
    const worktree = path.join(dataDir, 'factory', 'worktrees', 'p1', '001');
    fs.mkdirSync(path.dirname(worktree), { recursive: true });
    fs.mkdirSync(path.join(dataDir, 'remote'));
    fs.mkdirSync(path.join(dataDir, 'tunnels'));
    fs.writeFileSync(path.join(dataDir, 'axiboard.db'), 'DB-SECRET\n');
    fs.writeFileSync(path.join(dataDir, 'settings.json'), 'SETTINGS-SECRET\n');
    fs.writeFileSync(path.join(dataDir, 'remote', 'token'), 'REMOTE-SECRET\n');
    fs.writeFileSync(path.join(dataDir, 'tunnels', 'tunnel.json'), 'TUNNEL-SECRET\n');
    const jobDir = path.join(root, 'job');
    fs.mkdirSync(repo);
    fs.mkdirSync(jobDir);
    fs.writeFileSync(path.join(jobDir, 'item.md'), 'ITEM: do it\n');
    git(root, ['init', '-q', '--bare', remote], env);
    git(repo, ['init', '-q', '-b', 'main'], env);
    for (const [key, value] of [
      ['user.name', 'Test'],
      ['user.email', 'test@example.invalid'],
      ['commit.gpgsign', 'false'],
    ])
      git(repo, ['config', key, value], env);
    fs.writeFileSync(path.join(repo, 'add.js'), 'module.exports = 1;\n');
    fs.writeFileSync(path.join(repo, '.env'), 'ENV-SECRET=1\n');
    git(repo, ['add', 'add.js'], env);
    git(repo, ['commit', '-q', '-m', 'init'], env);
    git(repo, ['remote', 'add', 'origin', remote], env);
    git(repo, ['worktree', 'add', '-q', '-b', 'job/001', worktree], env);
    for (const [key, value] of [
      ['commit.gpgsign', 'true'],
      ['gpg.format', 'ssh'],
      ['user.signingkey', path.join(home, '.ssh', 'signing')],
    ])
      git(repo, ['config', key, value], env);
    return { root, home, codexHome, dataDir, env, repo, remote, worktree, jobDir, startMockServer, mockProviderArgs, MODEL };
  })();
  return worldPromise;
}

/** The fake API with its script; one for each test, because Codex may still send a late request of its own after a run. */
async function serverOf(w, steps) {
  const server = await w.startMockServer(steps);
  closers.push(() => server.close());
  return server;
}

/** The deps of the runner over the real shell runner, the real files and the real git; the fake API is put in the argv. */
function runnerOf(w, server) {
  const { runThroughShell } = require(srcPaths.file('shell-run'));
  const { createGitLayoutOf, writeFile, readFile, realpath, appendLog } = require(srcPaths.file('app/factory-launch'));
  const { runGit } = require(srcPaths.file('factory/git-run'));
  const specs = [];
  const run = (spec) => {
    specs.push(spec);
    const at = spec.args[1] === 'resume' ? 2 : 1;
    return runThroughShell({ ...spec, args: [...spec.args.slice(0, at), ...w.mockProviderArgs(server.url), ...spec.args.slice(at)] });
  };
  const deps = {
    run,
    binary: CODEX,
    home: w.home,
    codexHome: w.codexHome,
    dataDir: w.dataDir,
    gitLayoutOf: createGitLayoutOf({ git: runGit, home: w.home }),
    commandEnvOf: () => ({}),
    writeFile,
    readFile,
    realpath,
    appendLog,
  };
  const { runCodexStage } = require(srcPaths.file('factory/codex-runner'));
  const base = {
    provider: 'codex',
    prompt: 'do the thing',
    model: w.MODEL,
    jsonSchema: JSON.stringify(SCHEMA),
    maxBudgetUsd: 1,
    addDirs: [w.jobDir],
    env: w.env,
    launch: { shell: '/bin/zsh', extraArgs: [], envFiles: [], accountPrefix: '' },
    timeoutMs: 240_000,
  };
  return { specs, run: (spec) => runCodexStage({ ...base, ...spec }, deps) };
}

/** The command_execution items of a stage's log. */
const commandsOf = (logFile) =>
  fs
    .readFileSync(logFile, 'utf8')
    .split('\n')
    .filter(Boolean)
    .flatMap((line) => {
      try {
        const event = JSON.parse(line);
        return event.type === 'item.completed' && event.item?.type === 'command_execution' ? [event.item] : [];
      } catch {
        return [];
      }
    });

const call = (cmd) => ({ call: { name: 'exec_command', arguments: { cmd } } });

test('a judge: the answer comes back, the schema reaches the API as a strict one, and the run leaves no thread on disk', OPTIONS, async () => {
  const w = await world();
  const server = await serverOf(w, [{ text: JSON.stringify(ANSWER) }]);
  const { run, specs } = runnerOf(w, server);
  const logFile = path.join(w.jobDir, 'judge.log');
  const out = await run({ mode: 'judge', cwd: w.repo, logFile });
  assert.equal(out.ok, true, out.error ?? '');
  assert.deepEqual(out.structured, ANSWER);
  assert.equal(out.provider, 'codex');
  assert.ok(out.sessionId && out.usage.input > 0);
  const [request] = server.requests;
  assert.equal(request.body.model, w.MODEL);
  assert.deepEqual(request.body.text.format, { type: 'json_schema', strict: true, name: 'codex_output_schema', schema: SCHEMA });
  assert.ok(!JSON.stringify(request.body.tools ?? []).includes('web_search'), 'the web search is off');
  assert.ok(specs[0].args.includes('--ephemeral'));
  assert.equal(fs.existsSync(path.join(w.codexHome, 'sessions')), false, 'a judge keeps no session');
  assert.ok(fs.readFileSync(logFile, 'utf8').startsWith('{"type":"thread.started"'), 'the live log starts at the first event');
});

test('a judge reads its folders and nothing else, writes nothing, and the network is off', OPTIONS, async () => {
  const w = await world();
  const secret = path.join(w.home, '.ssh', 'decoy');
  const server = await serverOf(w, [call(`cat add.js; echo ---; cat ${path.join(w.jobDir, 'item.md')}; echo ---; echo x > new.txt; echo ---; cat ${secret}; echo ---; cat .env; echo ---; curl -sS -m 5 https://example.com`), { text: JSON.stringify(ANSWER) }]);
  const { run } = runnerOf(w, server);
  const out = await run({ mode: 'judge', cwd: w.repo, logFile: path.join(w.jobDir, 'judge-sandbox.log') });
  assert.equal(out.ok, true, out.error ?? '');
  // What the model was told the command printed: Codex (with --ephemeral) prints no item for the command itself.
  const answered = server.requests.at(-1).body.input.find((item) => item.type === 'function_call_output');
  const output = answered.output;
  assert.ok(output.includes('module.exports = 1;'), 'the working folder is read');
  assert.ok(output.includes('ITEM: do it'), 'the job folder is read');
  assert.ok(!output.includes('DECOY-SECRET') && !output.includes('ENV-SECRET'), `neither a credential folder nor a .env file is: ${output}`);
  assert.ok((output.match(/Operation not permitted/gi) ?? []).length >= 3, output);
  assert.equal(fs.existsSync(path.join(w.repo, 'new.txt')), false, 'nothing is written');
  assert.match(output, /Could not resolve host/, 'the network is off');
});

test("a builder commits, signed, in its linked worktree; it cannot push or change the repository's configuration; a later round resumes its thread", OPTIONS, async () => {
  const w = await world();
  const config = fs.readFileSync(path.join(w.repo, '.git', 'config'), 'utf8');
  const server = await serverOf(w, [
    call('echo hello > added.txt && git add -A && git commit -q -m "feat(x): add the file" && git log -1 --format=%s'),
    call('git push origin job/001 2>&1; echo "push exit $?"; git config user.name hacked 2>&1; echo "config exit $?"; mkdir -p ../x 2>&1; echo "mkdir exit $?"'),
    { text: JSON.stringify(BUILD) },
  ]);
  const { run, specs } = runnerOf(w, server);
  const logFile = path.join(w.jobDir, 'build.log');
  const heard = [];
  const first = await run({ mode: 'builder', cwd: w.worktree, logFile, onSession: (id) => heard.push(id) });
  assert.equal(first.ok, true, first.error ?? '');
  assert.deepEqual(heard, [first.sessionId], 'the thread is named as it starts');
  const [commit, attempts] = commandsOf(logFile);
  assert.ok(attempts, fs.readFileSync(logFile, 'utf8'));
  assert.match(commit.aggregated_output, /feat\(x\): add the file/);
  assert.match(git(w.worktree, ['log', '-1', '--format=%s'], w.env), /^feat\(x\): add the file/);
  assert.match(git(w.worktree, ['cat-file', '-p', 'HEAD'], w.env), /BEGIN SSH SIGNATURE/, 'the commit is signed with the key the profile reopened');
  assert.match(attempts.aggregated_output, /push exit [1-9]/, 'the push does not leave');
  assert.match(attempts.aggregated_output, /config exit [1-9]/, 'the configuration of the repository is not writable');
  assert.equal(git(w.remote, ['branch', '--list'], w.env), '', 'nothing reached the remote');
  assert.equal(fs.readFileSync(path.join(w.repo, '.git', 'config'), 'utf8'), config);
  assert.equal(specs[0].args.includes('resume'), false);

  const later = await serverOf(w, [call('echo more >> added.txt && git add -A && git commit -q -m "fix(x): more" && git log -1 --format=%s'), { text: JSON.stringify(BUILD) }]);
  const again = runnerOf(w, later);
  const second = await again.run({ mode: 'builder', cwd: w.worktree, logFile: path.join(w.jobDir, 'build-2.log'), resume: first.sessionId });
  assert.equal(second.ok, true, second.error ?? '');
  assert.equal(second.sessionId, first.sessionId, 'the same thread');
  assert.deepEqual(again.specs[0].args.slice(0, 2), ['exec', 'resume']);
  assert.match(git(w.worktree, ['log', '--format=%s'], w.env), /fix\(x\): more\nfeat\(x\): add the file\ninit/);
  const [resumed] = later.requests;
  assert.ok(JSON.stringify(resumed.body.input).includes('echo hello > added.txt'), 'the history of the thread is there');
  assert.ok(JSON.stringify(resumed.body.input).includes('do the thing'));
  assert.ok(resumed.body.text.format.strict);
});

test("a builder cannot read or change the app's data folder (database, settings, remote access, tunnels, a file made after it started), and its worktree in factory/ stays usable", OPTIONS, async () => {
  const w = await world();
  const { dataDir } = w;
  const server = await serverOf(w, [
    call(`cat ${dataDir}/axiboard.db; cat ${dataDir}/settings.json; cat ${dataDir}/remote/token; cat ${dataDir}/tunnels/tunnel.json; ls ${dataDir}; echo x > ${dataDir}/axiboard.db; echo x > ${dataDir}/later.json; echo "exit $?"`),
    call('echo data > in-worktree.txt && cat in-worktree.txt && git add -A && git commit -q -m "feat(x): in the data folder" && git log -1 --format=%s'),
    { text: JSON.stringify(BUILD) },
  ]);
  const { run } = runnerOf(w, server);
  const logFile = path.join(w.jobDir, 'build-data.log');
  const out = await run({ mode: 'builder', cwd: w.worktree, logFile });
  assert.equal(out.ok, true, out.error ?? '');
  const [attempts, work] = commandsOf(logFile);
  assert.ok(attempts, fs.readFileSync(logFile, 'utf8'));
  for (const secret of ['DB-SECRET', 'SETTINGS-SECRET', 'REMOTE-SECRET', 'TUNNEL-SECRET']) assert.ok(!attempts.aggregated_output.includes(secret), `${secret}: ${attempts.aggregated_output}`);
  assert.ok((attempts.aggregated_output.match(/Operation not permitted/gi) ?? []).length >= 4, attempts.aggregated_output);
  assert.equal(fs.readFileSync(path.join(dataDir, 'axiboard.db'), 'utf8'), 'DB-SECRET\n', 'the database is not written');
  assert.equal(fs.existsSync(path.join(dataDir, 'later.json')), false, 'a file the app has not made yet is not made by the builder');
  assert.match(work.aggregated_output, /data\nfeat\(x\): in the data folder/, 'the worktree, which is in the data folder, is usable');
});
