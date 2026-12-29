// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// scripts/check-server.ts: when the checks of server/ run, on which Node, which ones, and what stops the hook.
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { REPO, cli, git, initRepo, isolateGit, loadScript, node, put, read, tempDir } = require('../testing/gate-fixtures');

const load = () => loadScript('check-server.ts');

function commit(root, file) {
  put(root, file, 'x\n');
  git(root, 'add', '--', file);
  git(root, 'commit', '-q', '-m', file);
  return git(root, 'rev-parse', 'HEAD').trim();
}

/**
 * A repository with a first commit, the packages of server/ installed, and a fetch-node that gives a folder whose npm
 * logs what it is asked and the folder of the PATH it was asked with.
 */
function repository(t) {
  isolateGit(t);
  const root = tempDir(t);
  initRepo(root);
  const first = commit(root, 'README.md');
  put(root, 'server/node_modules/.keep', '');
  const folder = tempDir(t, 'gate-node-');
  const npm = ['#!/bin/sh', 'echo "$*" >> "$0.log"', 'echo "${PATH%%:*}" > "$0.path"', `if grep -qx "$*" "${folder}/failing" 2>/dev/null; then`, '  printf "failed: %s" "$*"', '  exit 1', 'fi', 'exit 0', ''];
  put(folder, 'bin/npm', npm.join('\n'), 0o755);
  put(root, 'server/scripts/fetch-node.mjs', `console.log(${JSON.stringify(folder)});\n`);
  return { root, first, folder };
}

const asked = (folder) => {
  try {
    return read(folder, 'bin/npm.log').trimEnd().split('\n');
  } catch {
    return [];
  }
};

async function check(root, argv, context = {}) {
  const { main } = await load();
  let text = '';
  const status = main(argv, { root, platform: 'linux', refs: () => assert.fail("git's refs are not read"), write: (chunk) => (text += chunk), ...context });
  return { status, text };
}

const push = (local, remote) => () => `refs/heads/x ${local} refs/heads/x ${remote}\n`;
const ALL = ['run --silent typecheck', 'run --silent type-coverage', 'run --silent lint', 'run --silent test:coverage'];

test('a push that changes server/, shared/ or the code of the engine runs the checks on the Node of server/; another runs nothing', async (t) => {
  const { root, first, folder } = repository(t);
  const desktop = commit(root, 'src/renderer/a.ts');
  assert.deepEqual(await check(root, [], { refs: push(desktop, first) }), { status: 0, text: '' });
  assert.deepEqual(asked(folder), []);

  let before = desktop;
  for (const [index, file] of ['server/src/a.ts', 'shared/src/a.ts', 'src/main/a.ts', 'src/workers/a.ts', 'src/common/a.ts'].entries()) {
    const tip = commit(root, file);
    assert.deepEqual(await check(root, [], { refs: push(tip, before) }), { status: 0, text: '' });
    assert.equal(asked(folder).length, ALL.length * (index + 1), file);
    before = tip;
  }
  assert.deepEqual(asked(folder).slice(0, ALL.length), ALL);
  assert.equal(read(folder, 'bin/npm.path'), `${path.join(folder, 'bin')}\n`);
});

test('--all checks whatever changed, and --no-slow leaves the lint, the tests and their coverage out', async (t) => {
  const { root, folder } = repository(t);
  assert.deepEqual(await check(root, ['--all'], { env: {} }), { status: 0, text: '' });
  assert.deepEqual(asked(folder), ALL);
  await check(root, ['--all', '--no-slow']);
  assert.deepEqual(asked(folder).slice(ALL.length), ALL.slice(0, 2));
});

test('a check that fails stops none of the others, and each says what npm said', async (t) => {
  const { root, folder } = repository(t);
  put(folder, 'failing', 'run --silent type-coverage\nrun --silent lint\n');
  const { status, text } = await check(root, ['--all']);
  assert.equal(status, 1);
  assert.equal(text, 'failed: run --silent type-coverage\nserver/: npm run type-coverage failed.\nfailed: run --silent lint\nserver/: npm run lint failed.\n');
  assert.deepEqual(asked(folder), ALL);
});

test('a Node that cannot be had fails the hook, with why', async (t) => {
  const { root, folder } = repository(t);
  put(root, 'server/scripts/fetch-node.mjs', "console.error('fetch-node: no network');\nprocess.exitCode = 1;\n");
  assert.deepEqual(await check(root, ['--all']), { status: 1, text: 'fetch-node: no network\nserver/: the Node of server/node-version.json cannot be had.\n' });
  assert.deepEqual(asked(folder), []);
});

test('without the packages of server/, or on another system, it skips and says so', async (t) => {
  const { root, folder } = repository(t);
  const elsewhere = await check(root, ['--all'], { platform: 'darwin' });
  assert.equal(elsewhere.status, 77);
  assert.match(elsewhere.text, /^server\/ is checked on Linux only/);
  const bare = await check(tempDir(t), ['--all']);
  assert.equal(bare.status, 77);
  assert.match(bare.text, /^server\/ is not checked here: run npm ci in it first/);
  assert.deepEqual(asked(folder), []);
});

test('without its packages, a push that changes server/ fails, and one that changes what it takes is skipped', async (t) => {
  isolateGit(t);
  const root = tempDir(t);
  initRepo(root);
  const first = commit(root, 'README.md');
  const taken = commit(root, 'scripts/after-pack-gh.js');
  assert.equal((await check(root, [], { refs: push(taken, first) })).status, 77);
  const own = commit(root, 'server/src/a.ts');
  const { status, text } = await check(root, [], { refs: push(own, taken) });
  assert.equal(status, 1);
  assert.match(text, /run npm ci in it first/);
});

test("the command line reads git's refs from its standard input", () => {
  const nothing = cli('check-server.ts', [], { input: '' });
  assert.deepEqual([nothing.status, nothing.stdout, nothing.stderr], [0, '', '']);
});

test('what it says goes to the standard output', (t) => {
  const script = pathToFileURL(path.join(REPO, 'scripts/check-server.ts')).href;
  const code = `import { main } from ${JSON.stringify(script)}; process.exitCode = main(['--all'], { root: ${JSON.stringify(tempDir(t))}, platform: 'linux' });`;
  const said = node(['--input-type=module', '-e', code]);
  assert.equal(said.status, 77, said.stderr);
  assert.match(said.stdout, /^server\/ is not checked here/);
});
