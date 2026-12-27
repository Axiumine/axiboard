// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The paths of src/main/pull-requests.ts that test/pull-requests.test.js leaves out: the real runner of gh (a fake `gh`
// that is a script: its answer, its exit code, a binary answer, an answer that is too long, one that does not come, one
// that cannot be started, and none installed), and gh failing while the files of a pull request or an action are run.
const srcPaths = require('../testing/paths');
const { test, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const pr = require(srcPaths.file('pull-requests'));

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pull-requests-cov-'));
after(() => fs.rmSync(dir, { recursive: true, force: true }));
const saved = process.env.AXIBOARD_GH;
after(() => {
  if (saved === undefined) delete process.env.AXIBOARD_GH;
  else process.env.AXIBOARD_GH = saved;
  pr.init({});
});

/** A `gh` for the runner: a script that does what its first argument says. */
function writeFakeGh() {
  const file = path.join(dir, 'gh');
  fs.writeFileSync(
    file,
    `#!${process.execPath}
const mode = process.argv[2];
if (mode === 'echo') {
  let input = '';
  process.stdin.on('data', (chunk) => { input += chunk; });
  process.stdin.on('end', () => {
    process.stdout.write(JSON.stringify({ args: process.argv.slice(3), input, gh: process.env.GH_PROMPT_DISABLED }));
    process.stderr.write('a warning');
    process.exit(3);
  });
} else if (mode === 'flood') {
  const chunk = Buffer.alloc(1024 * 1024, 97);
  const write = () => { for (let i = 0; i < 80; i++) if (!process.stdout.write(chunk)) return process.stdout.once('drain', write); };
  process.stdout.on('error', () => process.exit(0));
  write();
} else if (mode === 'hang') {
  setInterval(() => {}, 1000);
} else {
  process.stdout.write(Buffer.from([0, 1, 2, 255]));
}
`,
    { mode: 0o755 },
  );
  return file;
}

test('the real runner starts gh with the args and the input, in a clean environment, and tells the exit code, both outputs and the gh that ran', async () => {
  process.env.AXIBOARD_GH = writeFakeGh();
  pr.init({});
  const result = await pr.run(['echo', 'api', 'x'], { input: 'the input' });
  assert.equal(result.code, 3);
  assert.equal(result.stderr, 'a warning');
  assert.deepEqual(JSON.parse(result.stdout), { args: ['api', 'x'], input: 'the input', gh: '1' });
  assert.deepEqual(result.gh, { path: process.env.AXIBOARD_GH, source: 'override' });
  const nothing = await pr.run(['echo']);
  assert.equal(JSON.parse(nothing.stdout).input, '');
});

test('the real runner keeps a binary answer as bytes', async () => {
  process.env.AXIBOARD_GH = writeFakeGh();
  pr.init({});
  const result = await pr.run(['bytes'], { binary: true });
  assert.deepEqual([...result.stdout], [0, 1, 2, 255]);
});

test('the real runner fails when gh answers with more than the app reads, or does not answer in time', async () => {
  process.env.AXIBOARD_GH = writeFakeGh();
  pr.init({});
  await assert.rejects(pr.run(['flood']), /more data than the app reads/);
  await assert.rejects(pr.run(['hang'], { timeoutMs: 100 }), /gh did not answer within 0 s/);
});

test('the real runner says so when gh cannot be started, or is not installed', async () => {
  const broken = path.join(dir, 'broken-gh');
  fs.writeFileSync(broken, '#!/no/such/interpreter\n', { mode: 0o755 });
  process.env.AXIBOARD_GH = broken;
  pr.init({});
  await assert.rejects(pr.run(['echo']), (err) => err.code === 'gh-missing' && /GitHub CLI \(gh\) is needed/.test(err.message));
  // Arguments that cannot be passed to a process fail before it starts.
  process.env.AXIBOARD_GH = writeFakeGh();
  await assert.rejects(pr.run(['echo', 'a\0b']), (err) => err.code === 'ERR_INVALID_ARG_VALUE');
  // Nothing on the computer, nothing in the app.
  process.env.AXIBOARD_GH = path.join(dir, 'not-there');
  pr.init({ findBinary: () => null });
  const resources = process.resourcesPath;
  process.resourcesPath = undefined;
  try {
    await assert.rejects(pr.run(['echo']), (err) => err.code === 'gh-missing');
  } finally {
    process.resourcesPath = resources;
  }
});

const remote = { name: 'origin', url: 'git@github.com:acme/widgets.git' };
const git = { remoteList: async () => [remote], configListIncludes: async () => [] };

test('gh that fails while the files of a pull request are read, or an action runs, is a failure with its reason', async () => {
  pr.init({
    git,
    runGh: async () => {
      throw Object.assign(new Error('boom'), { code: 'gh-failed' });
    },
  });
  assert.deepEqual(await pr.files('/code/widgets', { number: 7 }), { error: 'boom', code: 'gh-failed' });
  assert.deepEqual(await pr.runAction('/code/widgets', { number: 7, action: 'close' }), { error: 'boom', code: 'gh-failed' });
  assert.deepEqual(await pr.runAction('/code/widgets', { number: 7, action: 'close' }), { error: 'boom', code: 'gh-failed' }, 'the folder is free again');
});

test('a repository that git cannot read is a failure of git, not a throw', async () => {
  pr.init({
    git: {
      remoteList: async () => {
        throw new Error('not a git repository');
      },
      configListIncludes: async () => [],
    },
    runGh: async () => ({}),
  });
  assert.deepEqual(await pr.targetFor('/code/widgets'), { failure: { error: 'not a git repository', code: 'git-failed' } });
  pr.init({
    git: {
      remoteList: async () => {
        throw Object.assign(Object.create(null), { toString: () => 'plain' });
      },
      configListIncludes: async () => [],
    },
    runGh: async () => ({}),
  });
  assert.deepEqual(await pr.targetFor('/code/widgets'), { failure: { error: 'plain', code: 'git-failed' } });
  assert.deepEqual(pr.targetSummary({ remote: 'origin', remotes: ['origin'], extra: 1 }), { remote: 'origin', remotes: ['origin'] });
  assert.equal(pr.repoArg({ host: 'github.com', owner: 'acme', repo: 'widgets' }), 'acme/widgets');
  assert.equal(pr.repoArg({ host: 'ghe.example.com', owner: 'acme', repo: 'widgets' }), 'ghe.example.com/acme/widgets');
});

test('a folder is claimed by one action at a time, and what the module says goes to the log it was given', () => {
  const lines = [];
  pr.init({ log: { info: (...args) => lines.push(args.join(' ')), error() {} } });
  assert.equal(pr.claim('/code/widgets'), true);
  assert.equal(pr.claim('/code/widgets'), false);
  pr.release('/code/widgets');
  assert.equal(pr.claim('/code/widgets'), true);
  pr.release('/code/widgets');
  pr.info('[pull-requests]', 'said');
  assert.deepEqual(lines, ['[pull-requests] said']);
  assert.deepEqual([pr.READ_TIMEOUT_MS, pr.FILES_TIMEOUT_MS, pr.ACTION_TIMEOUT_MS], [30_000, 60_000, 120_000]);
  assert.deepEqual(pr.ACTIONS, ['merge', 'draft', 'ready', 'close', 'reopen']);
  assert.deepEqual(pr.MERGE_METHODS, ['merge', 'squash', 'rebase']);
});
