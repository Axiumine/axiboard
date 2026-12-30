// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// folder-detect.ts: the check command a repository's files say, the submodules, and the folder as the factory uses it.
const srcPaths = require('../testing/paths');
const { test, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const { detectCheckCommand, effectiveCheck, hasSubmodules, resolveFolder } = require(srcPaths.file('src/main/factory/folder-detect.ts'));
const { defaultFolderSettings } = require(srcPaths.file('src/common/factory/settings.ts'));
const { builtInProtectedPaths } = require(srcPaths.file('src/common/factory/protected-paths.ts'));

const roots = [];
after(() => {
  for (const dir of roots) fs.rmSync(dir, { recursive: true, force: true });
});

/** A folder holding these files (name: text). */
function folder(files = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'axiboard-detect-'));
  roots.push(dir);
  for (const [name, text] of Object.entries(files)) fs.writeFileSync(path.join(dir, name), text);
  return dir;
}

const pkg = (scripts) => JSON.stringify({ name: 'p', scripts });

test('a package.json with a test script runs it with the manager its lockfile names, npm without one', () => {
  assert.equal(detectCheckCommand(folder({ 'package.json': pkg({ test: 'node t' }) })), 'npm test');
  assert.equal(detectCheckCommand(folder({ 'package.json': pkg({ test: 'node t' }), 'pnpm-lock.yaml': '' })), 'pnpm test');
  assert.equal(detectCheckCommand(folder({ 'package.json': pkg({ test: 'node t' }), 'yarn.lock': '' })), 'yarn test');
  assert.equal(detectCheckCommand(folder({ 'package.json': pkg({ test: 'node t' }), 'package-lock.json': '{}' })), 'npm test');
});

test('a package.json without a real test script is no check', () => {
  assert.equal(detectCheckCommand(folder({ 'package.json': pkg({ build: 'tsc' }) })), '');
  assert.equal(detectCheckCommand(folder({ 'package.json': JSON.stringify({ name: 'p' }) })), '');
  assert.equal(detectCheckCommand(folder({ 'package.json': pkg({ test: '  ' }) })), '');
  assert.equal(detectCheckCommand(folder({ 'package.json': pkg({ test: 5 }) })), '');
  assert.equal(detectCheckCommand(folder({ 'package.json': pkg({ test: 'echo "Error: no test specified" && exit 1' }) })), '');
  assert.equal(detectCheckCommand(folder({ 'package.json': 'not json' })), '');
});

test('Cargo.toml, go.mod, pytest and a Makefile test target each give their command', () => {
  assert.equal(detectCheckCommand(folder({ 'Cargo.toml': '[package]' })), 'cargo test');
  assert.equal(detectCheckCommand(folder({ 'go.mod': 'module x' })), 'go test ./...');
  assert.equal(detectCheckCommand(folder({ 'pytest.ini': '[pytest]' })), 'pytest');
  assert.equal(detectCheckCommand(folder({ 'pyproject.toml': '[tool.pytest.ini_options]\n' })), 'pytest');
  assert.equal(detectCheckCommand(folder({ 'setup.cfg': '[tool:pytest]\n' })), 'pytest');
  assert.equal(detectCheckCommand(folder({ Makefile: 'all:\n\techo\n\ntest:\n\tgo vet\n' })), 'make test');
  assert.equal(detectCheckCommand(folder({ Makefile: 'test : deps\n\ttrue\n' })), 'make test');
});

test('a Python project that does not use pytest, a Makefile without a test target and an empty folder have no check', () => {
  assert.equal(detectCheckCommand(folder({ 'pyproject.toml': '[project]\nname = "x"\n', 'setup.cfg': '[metadata]\n' })), '');
  assert.equal(detectCheckCommand(folder({ Makefile: 'all:\n\techo\nretest:\n\techo\n' })), '');
  assert.equal(detectCheckCommand(folder()), '');
  assert.equal(detectCheckCommand(path.join(os.tmpdir(), 'axiboard-detect-missing-folder')), '');
});

test('the first kind that applies wins: the package.json before Cargo, Cargo before go, then pytest, then make', () => {
  assert.equal(detectCheckCommand(folder({ 'package.json': pkg({ test: 'x' }), 'Cargo.toml': '', 'go.mod': '' })), 'npm test');
  assert.equal(detectCheckCommand(folder({ 'Cargo.toml': '', 'go.mod': '', 'pytest.ini': '', Makefile: 'test:\n' })), 'cargo test');
  assert.equal(detectCheckCommand(folder({ 'go.mod': '', 'pytest.ini': '', Makefile: 'test:\n' })), 'go test ./...');
  assert.equal(detectCheckCommand(folder({ 'pytest.ini': '', Makefile: 'test:\n' })), 'pytest');
});

test('a folder has submodules when it has a .gitmodules file', () => {
  assert.equal(hasSubmodules(folder({ '.gitmodules': '[submodule "x"]\n' })), true);
  assert.equal(hasSubmodules(folder()), false);
});

test('the check command that is set wins, trimmed; a blank one is found in the repository', () => {
  const dir = folder({ 'Cargo.toml': '' });
  assert.deepEqual(effectiveCheck('  npm run ci ', dir), { command: 'npm run ci', auto: false });
  assert.deepEqual(effectiveCheck('', dir), { command: 'cargo test', auto: true });
  assert.deepEqual(effectiveCheck('   ', dir), { command: 'cargo test', auto: true });
  assert.deepEqual(effectiveCheck('', folder()), { command: '', auto: true });
});

test('a folder is resolved from what is set and, where nothing is, from the repository', async () => {
  const dir = folder({ 'go.mod': '', '.gitmodules': '' });
  const asked = [];
  const baseOf = async (asking) => {
    asked.push(asking);
    return 'master';
  };
  assert.deepEqual(await resolveFolder(dir, undefined, baseOf), {
    path: dir,
    baseBranch: 'master',
    baseAuto: true,
    checkCommand: 'go test ./...',
    checkAuto: true,
    submodules: true,
    builtInPaths: builtInProtectedPaths(),
    reviewSwitches: true,
    screenshots: true,
  });
  assert.deepEqual(asked, [dir]);
  const set = { ...defaultFolderSettings(), baseBranch: 'develop', checkCommand: 'make ci' };
  assert.deepEqual(await resolveFolder(dir, set, baseOf), {
    path: dir,
    baseBranch: 'develop',
    baseAuto: false,
    checkCommand: 'make ci',
    checkAuto: false,
    submodules: true,
    builtInPaths: builtInProtectedPaths(),
    reviewSwitches: true,
    screenshots: true,
  });
  assert.deepEqual(asked, [dir], 'a base branch that is set is not looked for');
  const partial = await resolveFolder(folder(), { checkCommand: 'npm test' }, baseOf);
  assert.deepEqual([partial.baseBranch, partial.baseAuto, partial.submodules], ['master', true, false]);
});

test("the folder shows the paths that are protected in it: the built-in ones, and the repository's own files that it has", async () => {
  const dir = folder({ 'local.sh': '', '.strict-types-baseline.json': '', 'README.md': '' });
  fs.mkdirSync(path.join(dir, 'scripts'));
  fs.writeFileSync(path.join(dir, 'scripts', 'hooks.ts'), '');
  fs.writeFileSync(path.join(dir, 'scripts', 'other.ts'), '');
  const view = await resolveFolder(dir, undefined, async () => 'main');
  assert.deepEqual(view.builtInPaths, [...builtInProtectedPaths(), '.*-baseline.json', 'scripts/hooks.ts']);
  const alone = await resolveFolder(folder(), undefined, async () => 'main');
  assert.deepEqual(alone.builtInPaths, builtInProtectedPaths(), 'a folder that is not a repository of that kind has the built-in ones only');
  const missing = await resolveFolder(path.join(dir, 'nowhere'), undefined, async () => 'main');
  assert.deepEqual(missing.builtInPaths, builtInProtectedPaths());
});
