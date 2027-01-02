// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Running git-mq (src/main/merge-queue/git-mq-program.ts), with a script in its place: where it is found, what it is
// given, and how a run that does not end is stopped, with what it started.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const { createRunner, endPrograms, locateGitMq, GIT_MQ_REV } = require('../src/main/merge-queue/git-mq-program');
const { createGitMqEngine } = require('../src/main/merge-queue/git-mq-engine');

const skip = process.platform === 'win32' ? 'git-mq is not run on Windows' : false;

/** A folder with a `git-mq` that runs `body`, and the environment that finds it. */
function fake(t, body) {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'ax-mq-run-')));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const program = path.join(dir, 'git-mq');
  fs.writeFileSync(program, `#!${process.execPath}\n${body}\n`, { mode: 0o700 });
  return { dir, program, env: { ...process.env, AXIBOARD_GIT_MQ: program } };
}
const request = (cwd, more = {}) => ({ cwd, timeoutMs: 60_000, ...more });
const alive = (pid) => {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
};

async function until(check) {
  for (const end = performance.now() + 60_000; !check() && performance.now() < end;) await new Promise((resolve) => setTimeout(resolve, 25));
  assert.ok(check());
}

test('the program is the override, then one on PATH, then one in ~/.cargo/bin', { skip }, (t) => {
  const { dir, program } = fake(t, '');
  assert.equal(locateGitMq({ AXIBOARD_GIT_MQ: program, PATH: '' }), program);
  assert.equal(locateGitMq({ AXIBOARD_GIT_MQ: `${program}.gone`, PATH: dir }), program);
  const home = process.env.HOME;
  t.after(() => {
    process.env.HOME = home;
  });
  process.env.HOME = dir;
  assert.equal(locateGitMq({}), null);
  fs.mkdirSync(path.join(dir, '.cargo', 'bin'), { recursive: true });
  fs.copyFileSync(program, path.join(dir, '.cargo', 'bin', 'git-mq'));
  assert.equal(locateGitMq({ PATH: '' }), path.join(dir, '.cargo', 'bin', 'git-mq'));
});

test('it runs in the folder, without a shell, with an environment of its own', { skip }, async (t) => {
  const { dir, env } = fake(t, 'process.stdout.write(JSON.stringify({ args: process.argv.slice(2), cwd: process.cwd(), env: process.env })); process.stderr.write("said"); process.exit(3);');
  const begun = [];
  const run = createRunner({ started: (pid) => begun.push(pid), env: { ...env, PATH: undefined, MQ_OWNER: 'x', GIT_MQ_ALLOW_DIRECT_PUSH: '1', GIT_DIR: '/elsewhere', CLAUDECODE: '1', KEPT: 'yes' } });
  const answer = await run(['status', '; echo no'], request(dir));
  assert.equal(answer.code, 3);
  assert.equal(answer.stderr, 'said');
  assert.equal(begun.length, 1);
  const got = JSON.parse(answer.stdout);
  assert.deepEqual(got.args, ['status', '; echo no']);
  assert.equal(got.cwd, dir);
  assert.equal(got.env.KEPT, 'yes');
  assert.equal(got.env.NO_COLOR, '1');
  assert.equal(got.env.FORCE_COLOR, '0');
  assert.match(got.env.PATH, /\.cargo/);
  for (const name of ['MQ_OWNER', 'GIT_MQ_ALLOW_DIRECT_PUSH', 'GIT_DIR', 'CLAUDECODE']) assert.equal(got.env[name], undefined, name);
});

test('a missing program says how to install it, a missing folder is no repository', { skip }, async (t) => {
  const { dir, env } = fake(t, '');
  const home = process.env.HOME;
  t.after(() => {
    process.env.HOME = home;
  });
  process.env.HOME = dir;
  const none = createRunner({ env: { PATH: '' } });
  // Homebrew's folders are searched too: a git-mq there would be found.
  if (!locateGitMq({ PATH: '' })) await assert.rejects(none(['status'], request(dir)), (error) => error.code === 'engine-missing' && error.message.includes(`--rev ${GIT_MQ_REV}`));
  const run = createRunner({ env });
  await assert.rejects(run(['status'], request(path.join(dir, 'gone'))), { code: 'not-a-repo' });
  await assert.rejects(run(['status'], request(path.join(dir, 'git-mq'))), { code: 'not-a-repo' });
});

test('a program that cannot start fails', { skip }, async (t) => {
  const { dir, program, env } = fake(t, '');
  fs.chmodSync(program, 0o600);
  await assert.rejects(createRunner({ env })(['status'], request(dir)), { code: 'failed' });
});

/** A program that starts a child in a group of its own, as git-mq does with its checks, and waits. */
const WAITS = (trap) => `
const child = require('child_process').spawn(process.execPath, ['-e', ${JSON.stringify(trap)} + 'setInterval(() => {}, 1000)'], { detached: true, stdio: 'ignore' });
require('fs').writeFileSync('pid', String(child.pid));
setInterval(() => {}, 1000);`;

for (const [what, trap] of [
  ['ends', ''],
  ['ignores the first signal', 'process.on("SIGTERM", () => {});'],
]) {
  test(`a run over its time is stopped, with a check that ${what}`, { skip }, async (t) => {
    const { dir, env } = fake(t, WAITS(trap));
    await assert.rejects(createRunner({ env, graceMs: 300 })(['drain'], request(dir, { timeoutMs: 1500 })), { code: 'timeout' });
    const pid = Number(fs.readFileSync(path.join(dir, 'pid'), 'utf8'));
    await until(() => !alive(pid));
  });
}

test('a run over its time is stopped, with what it started in its own group', { skip }, async (t) => {
  // Such a child leads no group: the signal to its group finds none, the one to it ends it.
  const { dir, env } = fake(
    t,
    `
const child = require('child_process').spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000)'], { stdio: 'ignore' });
require('fs').writeFileSync('pid', String(child.pid));
setInterval(() => {}, 1000);`,
  );
  await assert.rejects(createRunner({ env, graceMs: 300 })(['drain'], request(dir, { timeoutMs: 1500 })), { code: 'timeout' });
  const pid = Number(fs.readFileSync(path.join(dir, 'pid'), 'utf8'));
  await until(() => !alive(pid));
});

test('a run can be stopped, before it starts too', { skip }, async (t) => {
  const { dir, env } = fake(t, 'process.on("SIGTERM", () => {}); require("fs").writeFileSync("up", ""); setInterval(() => {}, 1000);');
  const run = createRunner({ env, graceMs: 200 });
  const controller = new AbortController();
  const running = run(['drain'], request(dir, { signal: controller.signal }));
  await until(() => fs.existsSync(path.join(dir, 'up')));
  controller.abort();
  await assert.rejects(running, { code: 'stopped' });
  await assert.rejects(run(['drain'], request(dir, { signal: controller.signal })), { code: 'stopped' });
});

test('at the quit every program still running ends at once, with what it started', { skip }, async (t) => {
  endPrograms();
  const { dir, env } = fake(t, WAITS('process.on("SIGTERM", () => {});'));
  const running = createRunner({ env })(['drain'], request(dir));
  await until(() => fs.existsSync(path.join(dir, 'pid')) && fs.readFileSync(path.join(dir, 'pid'), 'utf8') !== '');
  const pid = Number(fs.readFileSync(path.join(dir, 'pid'), 'utf8'));
  endPrograms(50);
  await running;
  await until(() => !alive(pid));
});

test('more output than the app reads stops the run', { skip }, async (t) => {
  const { dir, env } = fake(t, 'const big = "x".repeat(1 << 20); const more = () => process.stdout.write(big, more); more();');
  await assert.rejects(createRunner({ env, graceMs: 200 })(['status'], request(dir)), { code: 'failed', message: /more data/ });
});

test('the engine runs the program found on this computer by default', { skip }, async (t) => {
  const { dir, program } = fake(t, 'console.log(JSON.stringify({ target_branch: "main" }));');
  const before = process.env.AXIBOARD_GIT_MQ;
  t.after(() => {
    if (before === undefined) delete process.env.AXIBOARD_GIT_MQ;
    else process.env.AXIBOARD_GIT_MQ = before;
  });
  process.env.AXIBOARD_GIT_MQ = program;
  assert.equal((await createGitMqEngine().status(dir)).targetBranch, 'main');
});

test('the installer of the Commands palette installs the commit the app is written for', () => {
  const { installers } = require('../src/common/installers/default-installers.json');
  const entry = installers.find(({ url }) => url === 'https://github.com/stefanpenner/git-mq');
  assert.ok(entry.description.includes(`--rev ${GIT_MQ_REV} --locked`));
});
