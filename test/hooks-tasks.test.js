// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// scripts/hooks.ts: the licence-header check and the tasks each git hook runs.
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { git, initRepo, isolateGit, loadScript, put, tempDir } = require('../testing/gate-fixtures');

const load = () => loadScript('hooks.ts');
const SPDX = '// SPDX-License-Identifier: GPL-3.0-only';
const COPYRIGHT = '// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni';
const HEADER = `${SPDX}\n${COPYRIGHT}\n`;
const TS = '--disable-warning=MODULE_TYPELESS_PACKAGE_JSON';

test('onPath tells whether a tool is on the PATH', async () => {
  const { onPath } = await load();
  assert.equal(onPath('sh'), true);
  assert.equal(onPath('no-such-tool-for-the-gate-tests'), false);
});

test('missingHeaders lists the staged files that need the licence header and do not start with it', async (t) => {
  const { missingHeaders } = await load();
  const root = tempDir(t);
  const files = {
    'src/ok.ts': `${HEADER}export {};\n`,
    'src/shebang.mjs': `#!/usr/bin/env node\n${HEADER}export {};\n`,
    'scripts/no-header.ts': 'export {};\n',
    'test/only-spdx.js': `${SPDX}\n'use strict';\n`,
    'shared/src/other-copyright.ts': `${SPDX}\n// Copyright (C) 2020 Somebody Else\n`,
    'testing/swapped.js': `${COPYRIGHT}\n${SPDX}\n`,
    'src/empty.tsx': '',
    'scripts/only-shebang.js': '#!/usr/bin/env node',
    'companion/src/ok.tsx': `${HEADER}export {};\n`,
    'companion/scripts/__tests__/node.test.js': `/** @jest-environment node */\n${HEADER}`,
    'companion/modules/a/ios/Module.swift': 'import ExpoModulesCore\n',
    'companion/modules/a/Module.kt': `${HEADER}package a\n`,
    'companion/src/no-header.ts': '/** @jest-environment node */\nexport {};\n',
    'companion/src/x.generated.ts': 'generated\n',
    'companion/node_modules/dep/index.js': 'vendored\n',
    'companion/app.json': '{}\n',
    'agent-guard.js': "'use strict';\n",
    'btw-hook.js': `${HEADER}`,
    'README.md': '# no header needed\n',
    'docs/guide.js': 'not under a headed folder\n',
    'src/data.json': '{}\n',
    'test/fixtures/sample.js': 'a fixture\n',
    'testing/classic/page.js': 'generated\n',
    'src/x.generated.ts': 'generated\n',
    'scripts/node_modules/dep/index.js': 'vendored\n',
    'other.js': 'not a headed file\n',
  };
  for (const [name, text] of Object.entries(files)) put(root, name, text);
  assert.deepEqual(missingHeaders(Object.keys(files), root), ['scripts/no-header.ts', 'test/only-spdx.js', 'shared/src/other-copyright.ts', 'testing/swapped.js', 'src/empty.tsx', 'scripts/only-shebang.js', 'companion/modules/a/ios/Module.swift', 'companion/src/no-header.ts', 'agent-guard.js']);
  assert.deepEqual(missingHeaders([], root), []);
});

test('missingHeaders reads the files from the repository when it is given no root', async () => {
  const { missingHeaders } = await load();
  assert.deepEqual(missingHeaders(['scripts/hooks.ts', 'README.md']), []);
});

const NODE = process.execPath;
const capsOf = (files) => ({ name: 'check-code-caps.ts', command: NODE, args: [TS, 'scripts/check-code-caps.ts', '--files', ...files] });
const bin = (root, name) => path.join(root, 'node_modules', '.bin', name);
const CACHE = ['--cache', '--cache-location', 'node_modules/.cache/eslint/'];

test('pre-commit always runs the code caps; with nothing staged it runs nothing else', async () => {
  const { preCommitTasks } = await load();
  const never = () => assert.fail('no optional tool is asked about');
  assert.deepEqual(preCommitTasks([], '/r', never), [capsOf([])]);
});

test('pre-commit checks every staged file for secrets, and lints the JavaScript and TypeScript ones', async () => {
  const { preCommitTasks } = await load();
  const never = () => assert.fail('no optional tool is asked about');
  const files = ['README.md', 'a.ts', 'b.tsx', 'c.js', 'd.jsx', 'e.mjs', 'f.cjs', 'g.mts', 'h.cts', 'i.json', 'j.css'];
  assert.deepEqual(preCommitTasks(files, '/r', never), [
    capsOf(files),
    { name: 'secrets', command: bin('/r', 'secretlint'), args: ['--maskSecrets', ...files] },
    { name: 'prettier', command: bin('/r', 'prettier'), args: ['--check', '--ignore-unknown', ...files] },
    {
      name: 'eslint',
      command: bin('/r', 'eslint'),
      args: ['--max-warnings', '0', '--no-warn-ignored', ...CACHE, 'a.ts', 'b.tsx', 'c.js', 'd.jsx', 'e.mjs', 'f.cjs', 'g.mts', 'h.cts'],
    },
  ]);
  const only = preCommitTasks(['README.md'], '/r', never);
  assert.deepEqual(
    only.map((task) => task.name),
    ['check-code-caps.ts', 'secrets', 'prettier'],
  );
});

test('pre-commit runs shellcheck on the shell scripts and the hooks, and actionlint on the workflows, when they are installed', async () => {
  const { preCommitTasks } = await load();
  const files = ['run.sh', '.githooks/pre-commit', 'a.ts', '.github/workflows/ci.yml', '.github/workflows/release.yaml'];
  const asked = [];
  const has = (tool) => {
    asked.push(tool);
    return true;
  };
  const tasks = preCommitTasks(files, '/r', has);
  assert.deepEqual(
    tasks.map((task) => task.name),
    ['check-code-caps.ts', 'secrets', 'prettier', 'eslint', 'shellcheck', 'actionlint'],
  );
  assert.deepEqual(tasks.at(-2), { name: 'shellcheck', command: 'shellcheck', args: ['run.sh', '.githooks/pre-commit'] });
  assert.deepEqual(tasks.at(-1), { name: 'actionlint', command: 'actionlint', args: ['.github/workflows/ci.yml', '.github/workflows/release.yaml'] });
  assert.deepEqual(asked, ['shellcheck', 'actionlint']);

  const missing = preCommitTasks(files, '/r', () => false);
  assert.deepEqual(
    missing.map((task) => task.name),
    ['check-code-caps.ts', 'secrets', 'prettier', 'eslint'],
  );
});

test('pre-commit lints companion/ with its own ESLint, in its folder, and only when its packages are there', async (t) => {
  const { preCommitTasks } = await load();
  const root = tempDir(t);
  const files = ['companion/src/a.tsx', 'src/b.ts', 'companion/README.md', 'companion/metro.config.js'];
  const lint = (tasks) => tasks.filter((task) => task.name.startsWith('eslint'));
  const options = ['--max-warnings', '0', '--no-warn-ignored', ...CACHE];
  const desktop = { name: 'eslint', command: bin(root, 'eslint'), args: [...options, 'src/b.ts'] };
  assert.deepEqual(lint(preCommitTasks(files, root, () => false)), [desktop]);

  const own = put(root, 'companion/node_modules/.bin/eslint', '');
  const companion = { name: 'eslint (companion/)', command: own, args: [...options, 'src/a.tsx', 'metro.config.js'], cwd: 'companion/' };
  assert.deepEqual(lint(preCommitTasks(files, root, () => false)), [desktop, companion]);
  assert.deepEqual(lint(preCommitTasks(['companion/src/a.tsx'], root, () => false)), [{ ...companion, args: [...options, 'src/a.tsx'] }]);
});

test('pre-commit lints server/ with its own ESLint, in its folder, and only when its packages are there', async (t) => {
  const { preCommitTasks } = await load();
  const root = tempDir(t);
  const files = ['server/src/ui/a.tsx', 'server/AGENTS.md', 'server/scripts/build.mjs'];
  const lint = (tasks) => tasks.filter((task) => task.name.startsWith('eslint'));
  assert.deepEqual(lint(preCommitTasks(files, root, () => false)), []);

  const own = put(root, 'server/node_modules/.bin/eslint', '');
  const args = ['--max-warnings', '0', '--no-warn-ignored', ...CACHE, 'src/ui/a.tsx', 'scripts/build.mjs'];
  assert.deepEqual(lint(preCommitTasks(files, root, () => false)), [{ name: 'eslint (server/)', command: own, args, cwd: 'server/' }]);
});

test('pre-commit leaves shellcheck and actionlint out for files that are neither scripts nor workflows', async () => {
  const { preCommitTasks } = await load();
  const never = () => assert.fail('no optional tool is asked about');
  const files = ['script.sh.txt', '.github/actions/checks/action.yml', '.github/workflows/readme.md', 'githooks/x'];
  assert.deepEqual(
    preCommitTasks(files, '/r', never).map((task) => task.name),
    ['check-code-caps.ts', 'secrets', 'prettier'],
  );
});

test('pre-commit asks the real PATH for the optional tools when it is not told', async () => {
  const { preCommitTasks, onPath } = await load();
  const names = (tasks) => tasks.map((task) => task.name);
  const shell = preCommitTasks(['run.sh']);
  assert.equal(names(shell).includes('shellcheck'), onPath('shellcheck'));
  const workflow = preCommitTasks(['.github/workflows/ci.yml']);
  assert.equal(names(workflow).includes('actionlint'), onPath('actionlint'));
  assert.equal(shell[1].command, path.join(path.resolve(__dirname, '..'), 'node_modules', '.bin', 'secretlint'));
});

test("pre-push runs the static checks side by side, then the two suites with coverage side by side and the gate, with the tracked files and git's refs; check too", async (t) => {
  isolateGit(t);
  const { checkTasks, prePushTasks } = await load();
  const root = tempDir(t);
  initRepo(root);
  put(root, 'b.txt', 'b');
  put(root, 'a dir/a.txt', 'a');
  put(root, 'untracked.txt', 'u');
  git(root, 'add', 'b.txt', 'a dir/a.txt');
  const refs = 'refs/heads/x 1111 refs/heads/x 2222\n';
  const [statics, ...rest] = prePushTasks(refs, root);
  assert.deepEqual(statics, [
    { name: 'typecheck', command: 'npm', args: ['run', '--silent', 'typecheck'] },
    { name: 'check-strict-types.ts', command: NODE, args: [TS, 'scripts/check-strict-types.ts'] },
    { name: 'eslint', command: 'npm', args: ['run', '--silent', 'lint'] },
    { name: 'prettier', command: 'npm', args: ['run', '--silent', 'format:check'] },
    { name: 'check-knip.ts', command: NODE, args: [TS, 'scripts/check-knip.ts'] },
    { name: 'dependency-cruiser', command: 'npm', args: ['run', '--silent', 'deps'] },
    { name: 'check-code-caps.ts', command: NODE, args: [TS, 'scripts/check-code-caps.ts'] },
    { name: 'secrets', command: bin(root, 'secretlint'), args: ['--maskSecrets', 'a dir/a.txt', 'b.txt'] },
    { name: 'check-companion.ts', command: NODE, args: [TS, 'scripts/check-companion.ts'], input: refs },
    { name: 'check-server.ts', command: NODE, args: [TS, 'scripts/check-server.ts'], input: refs },
  ]);
  const gate = [{ name: 'check-coverage.ts', command: NODE, args: [TS, 'scripts/check-coverage.ts'] }];
  const measured = [
    { name: 'tests with coverage (node)', command: 'npm', args: ['run', '--silent', 'test:coverage:node'] },
    { name: 'tests with coverage (vitest)', command: 'npm', args: ['run', '--silent', 'test:coverage:vitest'] },
  ];
  assert.deepEqual(rest, [measured, gate]);
  const apps = ['check-companion.ts', 'check-server.ts'].map((name) => ({ name, command: NODE, args: [TS, `scripts/${name}`, '--all'] }));
  assert.deepEqual(checkTasks(root), [[...statics.slice(0, -2), ...apps], measured, gate]);
});

test('pre-push without the slow checks runs the other static ones alone, and asks those of companion/ and server/ to leave the slow ones out', async (t) => {
  isolateGit(t);
  const { prePushTasks } = await load();
  const root = tempDir(t);
  initRepo(root);
  const refs = 'refs/heads/x 1111 refs/heads/x 2222\n';
  const [all] = prePushTasks(refs, root);
  const [without, ...rest] = prePushTasks(refs, root, { slow: false });
  assert.deepEqual(rest, [], 'no test, and no coverage to gate');
  const apps = [
    { name: 'check-companion.ts', command: NODE, args: [TS, 'scripts/check-companion.ts', '--no-lint'], input: refs },
    { name: 'check-server.ts', command: NODE, args: [TS, 'scripts/check-server.ts', '--no-slow'], input: refs },
  ];
  assert.deepEqual(without, [...all.slice(0, -2).filter((task) => task.name !== 'eslint'), ...apps]);
  assert.equal(without.length, all.length - 1);
});

test('pre-push in a repository with no tracked file hands secretlint no file', async (t) => {
  isolateGit(t);
  const { prePushTasks } = await load();
  const root = tempDir(t);
  initRepo(root);
  const [statics] = prePushTasks('', root);
  assert.deepEqual(statics.find((task) => task.name === 'secrets').args, ['--maskSecrets']);
});

test('pre-push and check read the repository of the hook when they are given no root', async () => {
  const { checkTasks, prePushTasks } = await load();
  const [statics] = prePushTasks('refs');
  // The caps and the apps of their own are asked in another way by each: the rest is the same.
  const own = ['check-code-caps.ts', 'check-companion.ts', 'check-server.ts'];
  const rest = (tasks) => tasks.filter((task) => !own.includes(task.name));
  assert.deepEqual(rest(checkTasks()[0]), rest(prePushTasks('')[0]));
  const secrets = statics.find((task) => task.name === 'secrets');
  assert.equal(secrets.command, path.join(path.resolve(__dirname, '..'), 'node_modules', '.bin', 'secretlint'));
  assert.ok(secrets.args.includes('package.json'));
});

test('pre-push holds the files changed since origin/main to the caps, and check the whole tree', async (t) => {
  isolateGit(t);
  const { checkTasks, prePushTasks } = await load();
  const root = tempDir(t);
  initRepo(root);
  put(root, 'old.ts', 'o');
  git(root, 'add', '.');
  git(root, 'commit', '-q', '-m', 'first');
  git(root, 'update-ref', 'refs/remotes/origin/main', 'HEAD');
  put(root, 'a new.ts', 'n');
  git(root, 'add', '.');
  git(root, 'commit', '-q', '-m', 'second');
  const caps = (tasks) => tasks.find((task) => task.name === 'check-code-caps.ts');
  assert.deepEqual(caps(prePushTasks('', root)[0]), capsOf(['a new.ts']));
  assert.deepEqual(caps(prePushTasks('', root, { slow: false })[0]), capsOf(['a new.ts']));
  assert.deepEqual(caps(checkTasks(root)[0]).args, [TS, 'scripts/check-code-caps.ts']);
});

test('pre-commit of a merge holds only what differs from both sides to the caps', async (t) => {
  isolateGit(t);
  const { preCommitTasks } = await load();
  const root = tempDir(t);
  initRepo(root);
  put(root, 'both.ts', 'a');
  git(root, 'add', '.');
  git(root, 'commit', '-q', '-m', 'first');
  git(root, 'switch', '-q', '-c', 'side');
  put(root, 'theirs.ts', 't');
  put(root, 'both.ts', 'b');
  git(root, 'add', '.');
  git(root, 'commit', '-q', '-m', 'side');
  git(root, 'switch', '-q', '-');
  put(root, 'mine.ts', 'm');
  git(root, 'add', '.');
  git(root, 'commit', '-q', '-m', 'mine');
  git(root, 'merge', '-q', '--no-commit', '--no-ff', 'side');
  put(root, 'both.ts', 'c');
  git(root, 'add', 'both.ts');
  const tasks = preCommitTasks(['both.ts', 'theirs.ts'], root, () => false);
  assert.deepEqual(tasks[0], capsOf(['both.ts']));
  assert.deepEqual(tasks.find((task) => task.name === 'prettier').args, ['--check', '--ignore-unknown', 'both.ts']);
});
