// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// scripts/check-companion.ts: when the checks of companion/ run, which ones, and what stops the hook.
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { REPO, callsOf, cli, git, initRepo, isolateGit, loadScript, node, pathStubs, put, tempDir } = require('../testing/gate-fixtures');

const load = () => loadScript('check-companion.ts');
const NONE = '0'.repeat(40);

const head = (root) => git(root, 'rev-parse', 'HEAD').trim();

function commit(root, file, text = 'x\n') {
  put(root, file, text);
  git(root, 'add', '--', file);
  git(root, 'commit', '-q', '-m', file);
  return head(root);
}

/** A repository with a first commit, the packages of companion/ installed, and an npm that logs what it is asked. */
function repository(t) {
  isolateGit(t);
  const root = tempDir(t);
  initRepo(root);
  const first = commit(root, 'README.md');
  put(root, 'companion/node_modules/.keep', '');
  put(root, 'companion/desktop/node_modules/.keep', '');
  return { root, first, stubs: pathStubs(t, ['npm']) };
}

async function check(root, argv, refs = () => assert.fail('git\'s refs are not read')) {
  const { main } = await load();
  let text = '';
  const status = main(argv, { root, refs, write: (chunk) => (text += chunk) });
  return { status, text };
}

const push = (local, remote) => () => `refs/heads/x ${local} refs/heads/x ${remote}\n`;

test('a push that changes companion/ or shared/ runs the typechecks and the lint; another runs nothing', async (t) => {
  const { root, first, stubs } = repository(t);
  const desktop = commit(root, 'src/a.ts');
  assert.deepEqual(await check(root, [], push(desktop, first)), { status: 0, text: '' });
  assert.deepEqual(callsOf(stubs, 'npm'), []);

  const companion = commit(root, 'companion/src/a.ts');
  assert.deepEqual(await check(root, [], push(companion, desktop)), { status: 0, text: '' });
  assert.deepEqual(callsOf(stubs, 'npm'), ['run --silent typecheck', 'run --silent desktop:typecheck', 'run --silent lint']);

  const shared = commit(root, 'shared/src/a.ts');
  await check(root, [], push(shared, companion));
  assert.equal(callsOf(stubs, 'npm').length, 6);
});

test('a push with --no-lint runs the typechecks alone', async (t) => {
  const { root, first, stubs } = repository(t);
  const companion = commit(root, 'companion/src/a.ts');
  assert.deepEqual(await check(root, ['--no-lint'], push(companion, first)), { status: 0, text: '' });
  assert.deepEqual(callsOf(stubs, 'npm'), ['run --silent typecheck', 'run --silent desktop:typecheck']);
});

test('a new branch is compared with origin/main, and a commit that is not here with it too', async (t) => {
  const { root, first } = repository(t);
  const { reachesCompanion } = await load();
  commit(root, 'companion/src/a.ts');
  const tip = commit(root, 'src/b.ts');
  // Nothing to compare with: the whole tree counts.
  assert.equal(reachesCompanion(root, push(tip, NONE)()), true);
  git(root, 'update-ref', 'refs/remotes/origin/main', first);
  assert.equal(reachesCompanion(root, push(tip, NONE)()), true);
  assert.equal(reachesCompanion(root, push(tip, 'f'.repeat(40))()), true);
  git(root, 'update-ref', 'refs/remotes/origin/main', `${tip}~1`);
  assert.equal(reachesCompanion(root, push(tip, NONE)()), false);
});

test('a deleted branch, and a push of nothing, change nothing', async (t) => {
  const { root, first } = repository(t);
  const { reachesCompanion } = await load();
  assert.equal(reachesCompanion(root, push(NONE, first)()), false);
  assert.equal(reachesCompanion(root, ''), false);
});

test('--all runs the tests too, whatever changed', async (t) => {
  const { root, stubs } = repository(t);
  assert.deepEqual(await check(root, ['--all']), { status: 0, text: '' });
  assert.deepEqual(callsOf(stubs, 'npm'), ['run --silent typecheck', 'run --silent desktop:typecheck', 'run --silent lint', 'run --silent test']);
});

test('the first check that fails stops the others, and says what npm said', async (t) => {
  const { root, stubs } = repository(t);
  put(stubs, 'failing', 'run --silent desktop:typecheck\n');
  const { status, text } = await check(root, ['--all']);
  assert.equal(status, 1);
  assert.equal(text, 'failed: run --silent desktop:typecheck\ncompanion/: npm run desktop:typecheck failed.\n');
  assert.equal(callsOf(stubs, 'npm').length, 2);
});

test('without the packages of companion/, or of its desktop/, it says so and passes', async (t) => {
  isolateGit(t);
  const root = tempDir(t);
  const stubs = pathStubs(t, ['npm']);
  for (const folder of ['companion/src', 'companion/node_modules']) {
    put(root, `${folder}/.keep`, '');
    const { status, text } = await check(root, ['--all']);
    assert.equal(status, 0);
    assert.match(text, /^companion\/ is not checked here: run npm ci and npm run desktop:install in it first\./);
  }
  assert.deepEqual(callsOf(stubs, 'npm'), []);
});

test('the command line reads git\'s refs from its standard input', () => {
  const nothing = cli('check-companion.ts', [], { input: '' });
  assert.deepEqual([nothing.status, nothing.stdout, nothing.stderr], [0, '', '']);
});

test('what it says goes to the standard output', (t) => {
  const script = pathToFileURL(path.join(REPO, 'scripts/check-companion.ts')).href;
  const code = `import { main } from ${JSON.stringify(script)}; process.exitCode = main(['--all'], { root: ${JSON.stringify(tempDir(t))} });`;
  const said = node(['--input-type=module', '-e', code]);
  assert.equal(said.status, 0, said.stderr);
  assert.match(said.stdout, /^companion\/ is not checked here/);
});

test('a range with no change gives no file', async () => {
  const { changedFiles } = await load();
  assert.deepEqual(changedFiles(REPO, 'HEAD', 'HEAD').filter(Boolean), []);
});
