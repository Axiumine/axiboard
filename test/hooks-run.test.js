// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// scripts/hooks.ts: running the tasks of a hook, and the two hooks end to end in a throw-away repository.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { REPO, callsOf, cli, copyScripts, git, initRepo, isolateGit, loadScript, node, pathStubs, put, read, tempDir } = require('../testing/gate-fixtures');

const load = () => loadScript('hooks.ts');
const HEADER = '// SPDX-License-Identifier: GPL-3.0-only\n// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni\n';
const NODE = process.execPath;

/** A task that runs `code` in node. */
const js = (name, code, extra = {}) => ({ name, command: NODE, args: ['-e', code], ...extra });

/** The text `runGroups` wrote, with the seconds hidden. */
const run = async (hook, groups, root) => {
  const { runGroups } = await load();
  let text = '';
  const status = await runGroups(hook, groups, (chunk) => (text += chunk), root);
  return { status, text: text.replace(/\(\d+\.\ds\)/g, '(Ns)').replace(/in \d+\.\ds/, 'in Ns') };
};

test('runGroups runs the tasks of a group side by side and reports each, then the total', async (t) => {
  const root = tempDir(t);
  const { status, text } = await run('demo', [[js('one', 'process.exit(0)'), js('two', 'console.log("hi")')]], root);
  assert.equal(status, 0);
  assert.equal(text, 'ok   one (Ns)\nok   two (Ns)\ndemo: all checks passed in Ns\n');
});

test('runGroups runs the tasks in the root, with colours on, and gives each task its input on stdin', async (t) => {
  const root = tempDir(t);
  const code = 'require("fs").writeFileSync(process.argv[1], [process.cwd(), process.env.FORCE_COLOR, require("fs").readFileSync(0, "utf8")].join("|"))';
  const seen = (name, input) => ({ name, command: NODE, args: ['-e', code, name], ...(input === undefined ? {} : { input }) });
  const { status } = await run('demo', [[seen('with-input', 'refs here'), seen('without')]], root);
  assert.equal(status, 0);
  assert.equal(fs.readFileSync(path.join(root, 'with-input'), 'utf8'), `${fs.realpathSync(root)}|1|refs here`);
  assert.equal(fs.readFileSync(path.join(root, 'without'), 'utf8'), `${fs.realpathSync(root)}|1|`);
});

test("runGroups keeps git's repository variables from the tasks, so a test's git never acts on this repository", async (t) => {
  const root = tempDir(t);
  const saved = { ...process.env };
  t.after(() => {
    for (const name of Object.keys(process.env)) if (!(name in saved)) delete process.env[name];
    Object.assign(process.env, saved);
  });
  // What git exports to a hook, and a setting of the computer that is not git's to clear.
  Object.assign(process.env, { GIT_DIR: '/repo/.git', GIT_INDEX_FILE: '/repo/.git/index', GIT_WORK_TREE: '/repo', GIT_PREFIX: '', GIT_SSH_COMMAND: 'ssh -4' });
  const names = ['GIT_DIR', 'GIT_INDEX_FILE', 'GIT_WORK_TREE', 'GIT_PREFIX', 'GIT_SSH_COMMAND'];
  const code = `require("fs").writeFileSync("env.json", JSON.stringify(${JSON.stringify(names)}.map((name) => process.env[name] ?? null)))`;
  const { status } = await run('demo', [[js('env', code)]], root);
  assert.equal(status, 0);
  assert.deepEqual(JSON.parse(fs.readFileSync(path.join(root, 'env.json'), 'utf8')), [null, null, null, null, 'ssh -4']);
});

test('taskEnvironment drops every variable git lists as local to a repository, and turns colours on', async (t) => {
  const { taskEnvironment } = await load();
  const env = taskEnvironment(tempDir(t), { GIT_DIR: 'd', GIT_COMMON_DIR: 'c', GIT_CONFIG_PARAMETERS: 'p', HOME: '/h', GIT_AUTHOR_NAME: 'a' });
  assert.deepEqual(env, { HOME: '/h', GIT_AUTHOR_NAME: 'a', FORCE_COLOR: '1' });
});

test('runGroups shows the output of a task that fails, ends it with a line break, and stops after that group', async (t) => {
  const root = tempDir(t);
  const failing = [js('bare', 'process.stdout.write("no line break"); process.exit(1)'), js('lined', 'process.stderr.write("with line break\\n"); process.exit(3)'), js('fine', 'process.exit(0)')];
  const later = js('later', 'require("fs").writeFileSync("ran", "yes")');
  const { status, text } = await run('demo', [failing, [later]], root);
  assert.equal(status, 1);
  assert.equal(text, 'FAIL bare (Ns)\nno line break\nFAIL lined (Ns)\nwith line break\nok   fine (Ns)\ndemo: failed. Fix the above, or see docs/quality-gates.md.\n');
  assert.equal(fs.existsSync(path.join(root, 'ran')), false);
});

test('runGroups runs the next group once the one before it passed', async (t) => {
  const root = tempDir(t);
  const first = js('first', 'require("fs").writeFileSync("first", "1")');
  const second = js('second', 'process.exit(require("fs").existsSync("first") ? 0 : 1)');
  const { status, text } = await run('demo', [[first], [second]], root);
  assert.equal(status, 0);
  assert.match(text, /^ok {3}first \(Ns\)\nok {3}second \(Ns\)\ndemo: all checks passed in Ns\n$/);
});

test('runGroups counts a task that cannot start, or that a signal killed, as failed, and says why', async (t) => {
  const root = tempDir(t);
  const missing = { name: 'missing', command: path.join(root, 'no-such-tool'), args: [], input: 'refs' };
  const killed = js('killed', 'process.kill(process.pid, "SIGKILL")');
  const { status, text } = await run('demo', [[missing, killed]], root);
  assert.equal(status, 1);
  assert.equal(text, `FAIL missing (Ns)\nspawn ${path.join(root, 'no-such-tool')} ENOENT\nFAIL killed (Ns)\n\ndemo: failed. Fix the above, or see docs/quality-gates.md.\n`);
});

test('runGroups with no group passes at once, and runs in the repository when it is given no root', async () => {
  const { runGroups } = await load();
  let text = '';
  assert.equal(await runGroups('demo', [], (chunk) => (text += chunk)), 0);
  assert.match(text, /^demo: all checks passed in \d+\.\ds\n$/);
  let ran = '';
  const task = js('cwd', 'process.stdout.write(process.cwd()); process.exit(1)');
  await runGroups('demo', [[task]], (chunk) => (ran += chunk));
  assert.ok(ran.includes(`\n${fs.realpathSync(REPO)}\n`), ran);
});

test('runGroups runs a task in the folder it asks for, from the root', async (t) => {
  const root = tempDir(t);
  put(root, 'companion/x', '');
  const { text } = await run('demo', [[js('cwd', 'process.stdout.write(process.cwd()); process.exit(1)', { cwd: 'companion/' })]], root);
  assert.ok(text.includes(`\n${path.join(root, 'companion')}\n`), text);
});

test('runGroups does not fail a task that exits without reading its input', async (t) => {
  const root = tempDir(t);
  const input = 'x'.repeat(4 * 1024 * 1024);
  const { status, text } = await run('demo', [[js('deaf', 'process.exit(0)', { input })]], root);
  assert.equal(status, 0);
  assert.equal(text, 'ok   deaf (Ns)\ndemo: all checks passed in Ns\n');
});

const BIN = ['eslint', 'prettier', 'secretlint'];
const TASK_SCRIPTS = ['check-code-caps.ts', 'check-strict-types.ts', 'check-knip.ts', 'check-coverage.ts', 'check-server.ts'];

/**
 * A repository the hooks run in: stub tools in node_modules/.bin, stub gate scripts, and stubs of npm, shellcheck
 * and actionlint on the PATH. Every stub logs its arguments; `failing` lists what a stub fails on.
 */
function repository(t) {
  isolateGit(t);
  const root = tempDir(t);
  initRepo(root);
  const stubs = pathStubs(t, ['npm', 'shellcheck', 'actionlint']);
  for (const name of BIN) {
    const body = ['#!/bin/sh', `echo "$*" >> "${root}/${name}.log"`, 'for f in "$@"; do', '  if [ -f "$f" ] && grep -q LEAK "$f"; then echo "$f"; exit 1; fi', 'done', 'exit 0', ''];
    put(root, `node_modules/.bin/${name}`, body.join('\n'), 0o755);
  }
  for (const name of TASK_SCRIPTS) put(root, `scripts/${name}`, `require('node:fs').appendFileSync('${name}.log', 'ran\\n');\n`);
  put(root, 'scripts/check-companion.ts', "const fs = require('node:fs');\nfs.writeFileSync('refs.log', fs.readFileSync(0, 'utf8') + process.argv.slice(2).join(' '));\n");
  return { root, stubs };
}

/** What `main` wrote for a hook, with the seconds hidden, and its status. */
async function hook(name, context) {
  const { main } = await load();
  let text = '';
  // Whoever runs the tests may have the variable of the hook in their shell: only a test that gives it has it.
  const status = await main([name], (chunk) => (text += chunk), { env: {}, ...context });
  return { status, text: text.replace(/\(\d+\.\ds\)/g, '(Ns)').replace(/in \d+\.\ds/, 'in Ns') };
}

test('pre-commit checks what is staged: the added, modified and renamed files that are still there', async (t) => {
  const { root, stubs } = repository(t);
  const committed = { 'src/mod.ts': `${HEADER}1\n`, 'src/old.ts': `${HEADER}2\n`, 'src/del.ts': `${HEADER}3\n`, 'docs/ghost.md': 'g\n', 'docs/keep.md': 'k\n' };
  for (const [name, text] of Object.entries(committed)) put(root, name, text);
  git(root, 'add', ...Object.keys(committed));
  git(root, 'commit', '-q', '-m', 'first');

  put(root, 'src/mod.ts', `${HEADER}changed\n`);
  git(root, 'mv', 'src/old.ts', 'src/new.ts');
  git(root, 'rm', '-q', 'src/del.ts');
  put(root, 'src/add.ts', `${HEADER}added\n`);
  put(root, 'docs/keep.md', 'a change that is not staged\n');
  put(root, 'docs/ghost.md', 'changed\n');
  put(root, '.githooks/pre-commit', '#!/bin/sh\n');
  put(root, '.github/workflows/ci.yml', 'name: ci\n');
  git(root, 'add', 'src/mod.ts', 'src/add.ts', 'docs/ghost.md', '.githooks', '.github');
  fs.rmSync(path.join(root, 'docs/ghost.md'));

  const { status, text } = await hook('pre-commit', { root, has: () => true });
  assert.equal(status, 0, text);
  assert.equal(text, ['ok   check-code-caps.ts (Ns)', 'ok   secrets (Ns)', 'ok   prettier (Ns)', 'ok   eslint (Ns)', 'ok   shellcheck (Ns)', 'ok   actionlint (Ns)', 'pre-commit: all checks passed in Ns\n'].join('\n'));
  assert.deepEqual(callsOf(root, 'secretlint'), ['--maskSecrets .githooks/pre-commit .github/workflows/ci.yml src/add.ts src/mod.ts src/new.ts']);
  assert.deepEqual(callsOf(root, 'prettier'), ['--check --ignore-unknown .githooks/pre-commit .github/workflows/ci.yml src/add.ts src/mod.ts src/new.ts']);
  assert.deepEqual(callsOf(root, 'eslint'), ['--max-warnings 0 --no-warn-ignored --cache --cache-location node_modules/.cache/eslint/ src/add.ts src/mod.ts src/new.ts']);
  assert.deepEqual(callsOf(stubs, 'shellcheck'), ['.githooks/pre-commit']);
  assert.deepEqual(callsOf(stubs, 'actionlint'), ['.github/workflows/ci.yml']);
  assert.equal(read(root, 'check-code-caps.ts.log'), 'ran\n');
});

test('pre-commit leaves shellcheck and actionlint out when they are not installed', async (t) => {
  const { root, stubs } = repository(t);
  put(root, 'run.sh', '#!/bin/sh\n');
  put(root, '.github/workflows/ci.yml', 'name: ci\n');
  git(root, 'add', 'run.sh', '.github');
  const { status, text } = await hook('pre-commit', { root, has: () => false });
  assert.equal(status, 0, text);
  assert.equal(text, 'ok   check-code-caps.ts (Ns)\nok   secrets (Ns)\nok   prettier (Ns)\npre-commit: all checks passed in Ns\n');
  assert.deepEqual(callsOf(stubs, 'shellcheck'), []);
});

test('pre-commit with nothing staged runs the code caps and nothing else', async (t) => {
  const { root } = repository(t);
  const { status, text } = await hook('pre-commit', { root, has: () => true });
  assert.equal(status, 0);
  assert.equal(text, 'ok   check-code-caps.ts (Ns)\npre-commit: all checks passed in Ns\n');
  assert.deepEqual(callsOf(root, 'secretlint'), []);
});

test('pre-commit stops at a file that lacks the licence header, and names it, before it runs any check', async (t) => {
  const { root } = repository(t);
  put(root, 'src/good.ts', `${HEADER}export {};\n`);
  put(root, 'src/bad.ts', 'export {};\n');
  put(root, 'test/bad.js', "'use strict';\n");
  git(root, 'add', 'src', 'test');
  const { status, text } = await hook('pre-commit', { root, has: () => true });
  assert.equal(status, 1);
  assert.equal(text, 'pre-commit: the licence header is missing (AGENTS.md, Rules):\n  src/bad.ts\n  test/bad.js\n');
  assert.deepEqual(callsOf(root, 'secretlint'), []);
  assert.equal(fs.existsSync(path.join(root, 'check-code-caps.ts.log')), false);
});

test('pre-commit fails, with the output of the check, when a check fails', async (t) => {
  const { root } = repository(t);
  put(root, 'notes.md', 'LEAK\n');
  git(root, 'add', 'notes.md');
  const { status, text } = await hook('pre-commit', { root, has: () => false });
  assert.equal(status, 1);
  assert.equal(text, 'ok   check-code-caps.ts (Ns)\nFAIL secrets (Ns)\nnotes.md\nFAIL prettier (Ns)\nnotes.md\npre-commit: failed. Fix the above, or see docs/quality-gates.md.\n');
});

test("pre-push runs the static checks and no test, with git's refs on the standard input of the companion check", async (t) => {
  const { root, stubs } = repository(t);
  put(root, 'tracked.txt', 'x\n');
  git(root, 'add', 'tracked.txt');
  const refs = 'refs/heads/x 1111 refs/heads/x 2222\n';
  const { status, text } = await hook('pre-push', { root, refs: () => refs });
  assert.equal(status, 0, text);
  assert.equal(
    text,
    [
      'ok   typecheck (Ns)',
      'ok   check-strict-types.ts (Ns)',
      'ok   eslint (Ns)',
      'ok   prettier (Ns)',
      'ok   check-knip.ts (Ns)',
      'ok   dependency-cruiser (Ns)',
      'ok   check-code-caps.ts (Ns)',
      'ok   secrets (Ns)',
      'ok   check-companion.ts (Ns)',
      'ok   check-server.ts (Ns)',
      'ok   tests with coverage (node) (Ns)',
      'ok   tests with coverage (vitest) (Ns)',
      'ok   check-coverage.ts (Ns)',
      'pre-push: all checks passed in Ns\n',
    ].join('\n'),
  );
  assert.deepEqual(callsOf(stubs, 'npm').sort(), ['run --silent deps', 'run --silent format:check', 'run --silent lint', 'run --silent test:coverage:node', 'run --silent test:coverage:vitest', 'run --silent typecheck']);
  assert.equal(read(root, 'refs.log'), refs);
  assert.deepEqual(callsOf(root, 'secretlint'), ['--maskSecrets tracked.txt']);
  assert.deepEqual(callsOf(root, 'eslint'), [], 'npm run lint starts it, with its two workers');
});

test('pre-push with AXIBOARD_SKIP_SLOW_CHECKS=1 says it leaves ESLint and the tests out, and runs the other checks', async (t) => {
  const { root, stubs } = repository(t);
  const { status, text } = await hook('pre-push', { root, refs: () => '', env: { AXIBOARD_SKIP_SLOW_CHECKS: '1' } });
  assert.equal(status, 0, text);
  assert.equal(
    text,
    [
      'pre-push: AXIBOARD_SKIP_SLOW_CHECKS=1, so ESLint and the tests with coverage are left out. The release runs them, and npm run check does now.',
      'ok   typecheck (Ns)',
      'ok   check-strict-types.ts (Ns)',
      'ok   prettier (Ns)',
      'ok   check-knip.ts (Ns)',
      'ok   dependency-cruiser (Ns)',
      'ok   check-code-caps.ts (Ns)',
      'ok   secrets (Ns)',
      'ok   check-companion.ts (Ns)',
      'ok   check-server.ts (Ns)',
      'pre-push: all checks passed in Ns\n',
    ].join('\n'),
  );
  assert.deepEqual(callsOf(root, 'eslint'), []);
  assert.deepEqual(callsOf(stubs, 'npm').sort(), ['run --silent deps', 'run --silent format:check', 'run --silent typecheck']);
  assert.equal(read(root, 'refs.log'), '--no-lint');
});

test('only 1 leaves the slow checks out of pre-push, and check runs them whatever the variable says', async (t) => {
  for (const value of ['', '0', 'false']) {
    const { root } = repository(t);
    const { text } = await hook('pre-push', { root, refs: () => '', env: { AXIBOARD_SKIP_SLOW_CHECKS: value } });
    assert.ok(text.includes('ok   eslint (Ns)\n') && text.includes('ok   tests with coverage (vitest) (Ns)\n'), `"${value}": ${text}`);
  }
  const { root } = repository(t);
  const { text } = await hook('check', { root, env: { AXIBOARD_SKIP_SLOW_CHECKS: '1' } });
  assert.ok(text.includes('ok   eslint (Ns)\n') && text.includes('ok   tests with coverage (vitest) (Ns)\n') && !text.includes('AXIBOARD_SKIP_SLOW_CHECKS'), text);
  assert.equal(read(root, 'refs.log'), '--all');
});

test('check runs the static checks, then the tests with coverage and the coverage gate, and reads no refs', async (t) => {
  const { root, stubs } = repository(t);
  const { status, text } = await hook('check', { root, refs: () => assert.fail('nothing is pushed') });
  assert.equal(status, 0, text);
  assert.ok(text.endsWith('ok   check-companion.ts (Ns)\nok   check-server.ts (Ns)\nok   tests with coverage (node) (Ns)\nok   tests with coverage (vitest) (Ns)\nok   check-coverage.ts (Ns)\ncheck: all checks passed in Ns\n'), text);
  assert.deepEqual(callsOf(stubs, 'npm').sort(), ['run --silent deps', 'run --silent format:check', 'run --silent lint', 'run --silent test:coverage:node', 'run --silent test:coverage:vitest', 'run --silent typecheck']);
  assert.equal(read(root, 'refs.log'), '--all');
});

test('pre-push and check stop before any check on a Node that package.json does not accept, and say which one they need', async (t) => {
  const { root, stubs } = repository(t);
  for (const name of ['pre-push', 'check']) {
    const { status, text } = await hook(name, { root, refs: () => '', node: 'v26.1.0' });
    assert.equal(status, 1);
    assert.match(text, /^[a-z-]+: Axiboard needs Node >=\S+ <\d+; this is Node 26\.1\.0\. Switch to it \(\.nvmrc\)\.\n$/);
    assert.ok(text.startsWith(`${name}: `), text);
  }
  assert.deepEqual(callsOf(stubs, 'npm'), []);
});

test('check does not run the tests when a static check fails', async (t) => {
  const { root, stubs } = repository(t);
  put(stubs, 'failing', 'run --silent typecheck\n');
  const { status, text } = await hook('check', { root, refs: () => '' });
  assert.equal(status, 1);
  assert.ok(text.startsWith('FAIL typecheck (Ns)\nfailed: run --silent typecheck\nok   check-strict-types.ts (Ns)\n'), text);
  assert.ok(text.endsWith('ok   check-companion.ts (Ns)\nok   check-server.ts (Ns)\ncheck: failed. Fix the above, or see docs/quality-gates.md.\n'), text);
  assert.equal(text.includes('tests'), false);
  assert.equal(
    callsOf(stubs, 'npm').some((call) => call.includes('test:coverage')),
    false,
  );
});

test("pre-push reads git's refs from the standard input unless it is given them", async (t) => {
  const { root } = repository(t);
  const { readStdin } = await load();
  assert.equal(typeof readStdin, 'function');
  const echo = node(['--input-type=module', '-e', `import { readStdin } from ${JSON.stringify(pathToFileURL(path.join(REPO, 'scripts/hooks.ts')).href)}; process.stdout.write(readStdin());`], { cwd: root, input: 'refs/heads/main 1 refs/heads/main 2\n' });
  assert.equal(echo.status, 0, echo.stderr);
  assert.equal(echo.stdout, 'refs/heads/main 1 refs/heads/main 2\n');
});

test('an unknown hook, or none, prints the usage and exits 2', async () => {
  const { main } = await load();
  for (const argv of [[], ['post-commit'], ['--help']]) {
    let text = '';
    assert.equal(await main(argv, (chunk) => (text += chunk)), 2);
    assert.equal(text, 'usage: node scripts/hooks.ts pre-commit|pre-push|check\n');
  }
});

test('the command line of the repository prints the usage on stderr and exits 2', () => {
  const none = cli('hooks.ts', []);
  assert.equal(none.status, 2);
  assert.equal(none.stdout, '');
  assert.equal(none.stderr, 'usage: node scripts/hooks.ts pre-commit|pre-push|check\n');
});

test('the command line, in a repository of its own: the hooks and check pass and fail with their exit codes', (t) => {
  const dir = copyScripts(t, ['hooks.ts', 'check-node.mjs']);
  put(dir, 'package.json', fs.readFileSync(path.join(REPO, 'package.json'), 'utf8'));
  isolateGit(t);
  delete process.env.AXIBOARD_SKIP_SLOW_CHECKS; // isolateGit puts it back.
  initRepo(dir);
  const stubs = pathStubs(t, ['npm', 'shellcheck', 'actionlint']);
  put(dir, 'node_modules/.bin/secretlint', '#!/bin/sh\nexit 0\n', 0o755);
  put(dir, 'node_modules/.bin/eslint', '#!/bin/sh\nexit 0\n', 0o755);
  for (const name of TASK_SCRIPTS) put(dir, `scripts/${name}`, '');
  put(dir, 'scripts/check-companion.ts', "const fs = require('node:fs');\nfs.writeFileSync('refs.log', fs.readFileSync(0, 'utf8') + process.argv.slice(2).join(' '));\n");
  const options = { from: dir, cwd: dir, input: 'refs/heads/x 1 refs/heads/x 2\n' };

  const commit = cli('hooks.ts', ['pre-commit'], options);
  assert.equal(commit.status, 0, commit.stderr);
  assert.match(commit.stderr, /pre-commit: all checks passed in \d+\.\ds\n$/);

  const push = cli('hooks.ts', ['pre-push'], options);
  assert.equal(push.status, 0, push.stderr);
  assert.match(push.stderr, /pre-push: all checks passed in \d+\.\ds\n$/);
  assert.equal(read(dir, 'refs.log'), options.input);

  put(stubs, 'failing', 'run --silent test:coverage:node\n');
  const failed = cli('hooks.ts', ['check'], options);
  assert.equal(failed.status, 1);
  assert.match(failed.stderr, /FAIL tests with coverage \(node\) \(\d+\.\ds\)\nfailed: run --silent test:coverage:node\nok {3}tests with coverage \(vitest\) \(\d+\.\ds\)\ncheck: failed\./);
});

test('a task that checked nothing is written as skip, with why, and is no failure', async (t) => {
  const { root } = repository(t);
  put(root, 'scripts/check-server.ts', "process.stdout.write('not checked here\\n'); process.exitCode = 77;\n");
  const { status, text } = await hook('pre-push', { root, refs: () => '' });
  assert.equal(status, 0, text);
  assert.ok(text.includes('skip check-server.ts (Ns)\nnot checked here\n'), text);
  assert.ok(text.endsWith('pre-push: all checks passed in Ns\n'), text);
});
