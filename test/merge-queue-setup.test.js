// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Turning the merge queue on and off (src/main/merge-queue/switching.ts, setup.ts, guards.ts, config-file.ts,
// repositories.ts, settings.ts), on real repositories.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFileSync } = require('node:child_process');

const { ownGitConfig, git, makeRepo, commit, worktree, memoryStore, fakeProgram } = require('../testing/merge-queue-repo');
ownGitConfig();

const { runGit } = require('../src/main/factory/git-run');
const { activate, deactivate, choices } = require('../src/main/merge-queue/switching');
const { readSettings, saveSettings, readCursor, saveCursor, forgetSettings } = require('../src/main/merge-queue/settings');
const { gateCommand, renderConfig } = require('../src/main/merge-queue/config-file');
const { repositoryOf } = require('../src/main/merge-queue/repositories');
const { removeGuards, installGuards } = require('../src/main/merge-queue/guards');

const PACKAGE = { 'package.json': JSON.stringify({ scripts: { test: 'node check.js' } }) };
const read = (file) => (fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : null);
const hook = (repo, name) => path.join(repo.root, '.git', 'hooks', name);
const config = (repo) => path.join(repo.root, '.mq.toml');
const excluded = (repo) => read(path.join(repo.root, '.git', 'info', 'exclude')) ?? '';
const status = (repo) => git(repo.root, 'status', '--porcelain');

function deps(projects, extra = {}) {
  const calls = [];
  return { calls, store: memoryStore(), git: runGit, run: fakeProgram(calls), program: () => "/opt/it's/git-mq", projects: () => projects, checkCommand: () => '', platform: 'linux', ...extra };
}

test('turning it on writes the check and the hooks, and the main folder stays clean; turning it off takes them back', async () => {
  const repo = makeRepo(PACKAGE);
  const exclude = excluded(repo);
  const on = deps([{ id: 'p', folders: [repo.root] }]);
  assert.deepEqual(await activate(on, 'p'), { ok: true, repository: repo.root, warnings: [] });
  const written = read(config(repo));
  assert.match(written, /target_branch = "main"\nstrategy = "merge"\npush_policy = "auto"\nauto_drain = false/);
  assert.match(written, /pool_size = 0/);
  assert.match(written, /npm test/);
  assert.equal(status(repo), '');
  assert.equal(status({ root: worktree(repo, 's1') }), '');
  // The hook names the program itself, so an installed one never takes its place; the PATH is the way back.
  const named = `'${path.resolve("/opt/it's/git-mq").replaceAll("'", "'\\''")}'`;
  assert.ok(read(hook(repo, 'pre-commit')).includes(`\nif [ -x ${named} ]; then exec ${named} hook pre-commit "$@"; fi\nexec git-mq hook pre-commit "$@"\n`), read(hook(repo, 'pre-commit')));
  assert.equal(readSettings(on.store, 'p').enabled, true);

  await deactivate(on, 'p');
  assert.equal(read(config(repo)), null);
  assert.equal(excluded(repo), exclude);
  assert.equal(read(hook(repo, 'pre-commit')), null);
  assert.equal(read(hook(repo, 'pre-push')), null);
  assert.deepEqual(readSettings(on.store, 'p'), { enabled: false, repository: repo.root, landing: 'direct', strategy: 'merge', target: 'main', written: null });
  await deactivate(on, 'p');
});

test('turning it on again takes back the old choice first', async () => {
  const repo = makeRepo(PACKAGE);
  const on = deps([{ id: 'p', folders: [repo.root] }]);
  await activate(on, 'p');
  const answer = await activate(on, 'p', { landing: 'approve', strategy: 'cherry-pick' });
  assert.equal(answer.ok, true);
  assert.match(answer.warnings.join(' '), /solves a conflict with a merge cannot land/);
  assert.match(read(config(repo)), /strategy = "cherry-pick"\npush_policy = "approve"/);
  assert.equal(excluded(repo).match(/\/\.mq\.toml/g).length, 1);
  assert.equal(readSettings(on.store, 'p').strategy, 'cherry-pick');
});

test('one repository has to be chosen among several; one without origin is none', async () => {
  const one = makeRepo(PACKAGE);
  const two = makeRepo(PACKAGE);
  const local = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'mq-local-')));
  git(local, 'init', '--quiet');
  const on = deps([{ id: 'p', folders: [local, one.root, worktree(one, 'w'), two.root, path.join(local, 'gone'), os.tmpdir()] }]);
  assert.deepEqual(await choices(on, 'p'), [one.root, two.root]);
  assert.deepEqual(await choices(on, 'nobody'), []);
  assert.deepEqual(await activate(on, 'p'), { ok: false, error: 'Choose the repository of the queue.', repositories: [one.root, two.root] });
  assert.equal((await activate(on, 'p', { repository: local })).ok, false);
  assert.equal((await activate(on, 'p', { repository: two.root })).repository, two.root);
  assert.equal(read(config(one)), null);
  assert.match((await activate(deps([{ id: 'q', folders: [local] }]), 'q')).error, /remote named origin/);
});

test('what cannot be done is said, and nothing is written', async () => {
  const repo = makeRepo();
  const projects = [{ id: 'p', folders: [repo.root] }];
  assert.match((await activate(deps(projects, { platform: 'freebsd' }), 'p')).error, /not available on this system/);
  assert.match((await activate(deps(projects, { program: () => null }), 'p')).error, /not installed/);
  assert.match((await activate(deps(projects), 'p')).error, /No command that checks/);
  assert.equal(read(config(repo)), null);
  assert.equal(read(hook(repo, 'pre-push')), null);
  // The repository goes between the list and the set-up.
  let asked = 0;
  const vanishing = async (args, folder) => (args[0] === 'rev-parse' && asked++ > 0 ? { code: 1, stdout: '', stderr: '' } : runGit(args, folder));
  assert.match((await activate(deps(projects, { git: vanishing }), 'p')).error, /not there any more/);
});

test('the check set for the repository is the one written', async () => {
  const repo = makeRepo();
  assert.equal((await activate(deps([{ id: 'p', folders: [repo.root] }], { checkCommand: () => 'sh check.sh' }), 'p')).ok, true);
  assert.match(read(config(repo)), /sh check\.sh/);
});

test('a .mq.toml of the repository is used as it is, and stays', async () => {
  const own = '[queue]\nauto_drain = true\n';
  const repo = makeRepo(PACKAGE);
  fs.writeFileSync(config(repo), own);
  const on = deps([{ id: 'p', folders: [repo.root] }]);
  const answer = await activate(on, 'p');
  assert.equal(answer.warnings.length, 3);
  await deactivate(on, 'p');
  assert.equal(read(config(repo)), own);

  const committed = makeRepo({ ...PACKAGE, '.mq.toml': '[queue]\n' });
  git(committed.root, 'rm', '--quiet', '--cached', '.mq.toml');
  fs.unlinkSync(config(committed));
  const other = deps([{ id: 'p', folders: [committed.root] }]);
  assert.equal((await activate(other, 'p')).warnings.length, 2);
  assert.equal(read(config(committed)), null);
});

test('a file that was edited or committed since stays', async () => {
  const repo = makeRepo(PACKAGE);
  const on = deps([{ id: 'p', folders: [repo.root] }]);
  await activate(on, 'p');
  fs.appendFileSync(config(repo), '# mine\n');
  await deactivate(on, 'p');
  assert.match(read(config(repo)), /# mine/);
  assert.match(excluded(repo), /\/\.mq\.toml/);

  const second = makeRepo(PACKAGE);
  const other = deps([{ id: 'p', folders: [second.root] }]);
  await activate(other, 'p');
  git(second.root, 'add', '--force', '.mq.toml');
  commit(second.root, {}, 'keep');
  await deactivate(other, 'p');
  assert.notEqual(read(config(second)), null);
});

test('a file git ignores already needs no line; an exclude file without a last newline keeps its lines', async () => {
  const ignored = makeRepo({ ...PACKAGE, '.gitignore': '.mq.toml\n' });
  const before = excluded(ignored);
  const on = deps([{ id: 'p', folders: [ignored.root] }]);
  await activate(on, 'p');
  assert.equal(excluded(ignored), before);
  await deactivate(on, 'p');
  assert.equal(read(config(ignored)), null);

  const bare = makeRepo(PACKAGE);
  fs.rmSync(path.join(bare.root, '.git', 'info'), { recursive: true });
  await activate(deps([{ id: 'p', folders: [bare.root] }]), 'p');
  assert.equal(excluded(bare), '/.mq.toml\n');

  const repo = makeRepo(PACKAGE);
  fs.writeFileSync(path.join(repo.root, '.git', 'info', 'exclude'), 'mine');
  const other = deps([{ id: 'p', folders: [repo.root] }]);
  await activate(other, 'p');
  assert.equal(excluded(repo), 'mine\n/.mq.toml\n');
  fs.rmSync(path.join(repo.root, '.git', 'info'), { recursive: true });
  await deactivate(other, 'p');
  assert.equal(read(config(repo)), null);
});

test('projects of one repository share the set-up, taken back by the last', async () => {
  const repo = makeRepo(PACKAGE);
  const on = deps([
    { id: 'a', folders: [repo.root] },
    { id: 'b', folders: [repo.root] },
  ]);
  await activate(on, 'a');
  await activate(on, 'b');
  await deactivate(on, 'a');
  assert.notEqual(read(config(repo)), null);
  assert.notEqual(read(hook(repo, 'pre-push')), null);
  await deactivate(on, 'b');
  assert.equal(read(config(repo)), null);
  assert.equal(read(hook(repo, 'pre-push')), null);

  // The other one has its own record: it keeps it.
  await activate(on, 'a');
  await activate(on, 'b');
  saveSettings(on.store, 'b', { ...readSettings(on.store, 'b'), written: { config: 'kept', exclude: true, hooks: { 'pre-push': 'x' } } });
  await deactivate(on, 'a');
  assert.deepEqual(readSettings(on.store, 'b').written.config, 'kept');
  assert.equal(readSettings(on.store, 'b').written.hooks['pre-push'], 'x');
  // One whose record is empty takes the whole of the other's.
  await activate(on, 'a');
  saveSettings(on.store, 'a', { ...readSettings(on.store, 'a'), written: { config: 'mine', exclude: false, hooks: {} } });
  saveSettings(on.store, 'b', { ...readSettings(on.store, 'b'), written: null });
  await deactivate(on, 'a');
  assert.deepEqual(readSettings(on.store, 'b').written, { config: 'mine', exclude: false, hooks: {} });
});

test('turning off a repository that is gone only forgets it', async () => {
  const repo = makeRepo(PACKAGE);
  const on = deps([{ id: 'p', folders: [repo.root] }]);
  await activate(on, 'p');
  fs.rmSync(repo.base, { recursive: true });
  await deactivate(on, 'p');
  assert.equal(readSettings(on.store, 'p').enabled, false);
});

test('the integration mode makes its branch on origin once, and only for a repository that can be checked', async () => {
  const unchecked = makeRepo();
  assert.match((await activate(deps([{ id: 'p', folders: [unchecked.root] }]), 'p', { landing: 'integration' })).error, /No command that checks/);
  assert.equal(git(unchecked.origin, 'branch', '--list', 'merge-queue'), '');
  const repo = makeRepo(PACKAGE);
  git(repo.root, 'remote', 'set-head', 'origin', '--delete');
  const on = deps([{ id: 'p', folders: [repo.root] }]);
  assert.equal((await activate(on, 'p', { landing: 'integration' })).ok, true);
  assert.match(read(config(repo)), /target_branch = "merge-queue"/);
  const made = git(repo.origin, 'rev-parse', 'merge-queue');
  assert.equal(made, git(repo.origin, 'rev-parse', 'main'));
  assert.equal((await activate(on, 'p', { landing: 'integration' })).ok, true);
  assert.equal(git(repo.origin, 'rev-parse', 'merge-queue'), made);
});

test('a branch that cannot be made is said', async () => {
  const repo = makeRepo(PACKAGE);
  const failing = async (args, folder) => (args[0] === 'push' ? { code: 1, stdout: '', stderr: 'refused by the server' } : runGit(args, folder));
  const answer = await activate(deps([{ id: 'p', folders: [repo.root] }], { git: failing }), 'p', { landing: 'integration' });
  assert.match(answer.error, /git push failed: refused by the server/);
  // Without a HEAD of origin, main is taken as its default branch.
  const headless = async (args, folder) => (args[0] === 'symbolic-ref' ? { code: 1, stdout: '', stderr: '' } : runGit(args, folder));
  assert.equal((await activate(deps([{ id: 'p', folders: [repo.root] }], { git: headless }), 'p', { landing: 'integration' })).ok, true);
});

test('hooks of the user and a hooks folder elsewhere are left, and said', async () => {
  const repo = makeRepo(PACKAGE);
  fs.writeFileSync(hook(repo, 'pre-push'), '#!/bin/sh\necho mine\n');
  const on = deps([{ id: 'p', folders: [repo.root] }]);
  assert.match((await activate(on, 'p')).warnings[0], /hooks of its own/);
  assert.equal(read(hook(repo, 'pre-commit')), null);
  await deactivate(on, 'p');
  assert.match(read(hook(repo, 'pre-push')), /mine/);
  assert.deepEqual(on.calls, []);

  const elsewhere = makeRepo(PACKAGE);
  git(elsewhere.root, 'config', 'core.hooksPath', '.githooks');
  assert.match((await activate(deps([{ id: 'p', folders: [elsewhere.root] }]), 'p')).warnings[0], /core\.hooksPath/);
  assert.equal(read(hook(elsewhere, 'pre-push')), null);
});

test("hooks git-mq installed before stay the user's; a failed install is said; an edited hook stays", async () => {
  const repo = makeRepo(PACKAGE);
  const found = await repositoryOf(runGit, repo.root);
  await fakeProgram()(['hook', 'install'], { cwd: repo.root });
  const given = { git: runGit, run: fakeProgram(), program: () => null };
  assert.deepEqual(await installGuards(given, found), { hooks: {}, warning: null });
  fs.unlinkSync(hook(repo, 'pre-commit'));
  const failed = await installGuards({ ...given, run: async () => ({ code: 1, stdout: '', stderr: '' }) }, found);
  assert.match(failed.warning, /could not be installed/);
  fs.unlinkSync(hook(repo, 'pre-push'));
  const { hooks } = await installGuards(given, found);
  assert.doesNotMatch(hooks['pre-push'], /-x /);
  fs.appendFileSync(hook(repo, 'pre-push'), 'echo more\n');
  removeGuards(found, { ...hooks, other: 'x' });
  assert.equal(read(hook(repo, 'pre-commit')), null);
  assert.notEqual(read(hook(repo, 'pre-push')), null);
  // A program that writes nothing leaves a shim with no command to find.
  fs.rmSync(path.join(repo.root, '.git', 'hooks'), { recursive: true });
  fs.mkdirSync(path.join(repo.root, '.git', 'hooks'));
  const silent = await installGuards({ ...given, run: async () => ({ code: 0, stdout: '', stderr: '' }) }, found);
  assert.equal(silent.hooks['pre-commit'], '');
});

test("the hook runs the app's program before one on the PATH, and that one only when the app's is gone", { skip: process.platform === 'win32' && 'the hook is run with sh' }, async () => {
  const repo = makeRepo(PACKAGE);
  const found = await repositoryOf(runGit, repo.root);
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mq-shim-'));
  const script = (name) => {
    const program = path.join(dir, name, 'git-mq');
    fs.mkdirSync(path.dirname(program));
    fs.writeFileSync(program, `#!/bin/sh\necho ${name} "$@"\n`, { mode: 0o755 });
    return program;
  };
  const ours = script('ours');
  const other = script('other');
  await installGuards({ git: runGit, run: fakeProgram(), program: () => ours }, found);
  const run = () => execFileSync('/bin/sh', [hook(repo, 'pre-push'), 'origin'], { env: { PATH: path.dirname(other) }, encoding: 'utf8' });
  assert.equal(run(), 'ours hook pre-push origin\n');
  fs.rmSync(ours);
  assert.equal(run(), 'other hook pre-push origin\n');
  fs.rmSync(dir, { recursive: true, force: true });
});

test('the check keeps to four cores, and a Node project installs its packages when the lockfile changes', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mq-gate-'));
  const pkg = (test) => fs.writeFileSync(path.join(dir, 'package.json'), JSON.stringify({ scripts: { test } }));
  assert.match(gateCommand(dir, 'cargo test', 'linux'), /^export NO_COLOR=1 FORCE_COLOR=0 CARGO_BUILD_JOBS=4 .*; cargo test$/);
  assert.match(gateCommand(dir, 'npm test', 'linux'), /; npm test$/);
  pkg('jest --ci');
  assert.match(gateCommand(dir, 'npm test', 'linux'), /; npm test -- --maxWorkers=4$/);
  pkg('vitest run && node x.js');
  assert.match(gateCommand(dir, 'npm test', 'linux'), /; npm test$/);
  pkg('vitest run');
  for (const [name, lock, install] of [
    ['npm', 'package-lock.json', 'npm ci'],
    ['pnpm', 'pnpm-lock.yaml', 'pnpm install'],
    ['yarn', 'yarn.lock', 'yarn install'],
  ]) {
    fs.writeFileSync(path.join(dir, lock), '');
    const command = gateCommand(dir, `${name} test`, 'linux');
    assert.ok(command.includes(`cmp -s ${lock} node_modules/.merge-queue-lock || { ${install}`), command);
    assert.ok(command.endsWith(`{ ${name} test -- --maxWorkers=4; }`), command);
  }
  assert.match(renderConfig({ landing: 'direct', strategy: 'merge', target: 'main', gate: 'a "b"\n' }), /run = "a \\"b\\"\\n"/);
});

test('settings are off unless turned on, and odd rows read as the defaults', () => {
  const store = memoryStore();
  assert.deepEqual(readSettings(store, 'p'), { enabled: false, repository: null, landing: 'direct', strategy: 'merge', target: null, written: null });
  store.setSetting('mergeQueue:p', { enabled: true, landing: 'x', written: { hooks: { a: 1, b: 'c' } } });
  assert.deepEqual(readSettings(store, 'p'), { enabled: false, repository: null, landing: 'direct', strategy: 'merge', target: null, written: { config: null, exclude: false, hooks: { b: 'c' } } });
  store.setSetting('mergeQueueRead:p', { at: 'x' });
  assert.equal(readCursor(store, 'p'), null);
  saveCursor(store, 'p', { at: 1, seen: ['a', 2] });
  assert.deepEqual(readCursor(store, 'p'), { at: 1, seen: ['a'] });
  forgetSettings(store, 'p');
  assert.equal(store.rows.size, 0);
});

test('a repository without a main folder beside its git folder is none', async () => {
  const repo = makeRepo();
  assert.equal(await repositoryOf(runGit, repo.origin), null);
  assert.equal(await repositoryOf(runGit, path.join(repo.base, 'gone')), null);
  commit(repo.root, { b: 'b' });
  assert.equal((await repositoryOf(runGit, repo.root)).commonDir, path.join(repo.root, '.git'));
});
