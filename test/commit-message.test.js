// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
const srcPaths = require('../testing/paths');
const test = require('node:test');
const assert = require('node:assert/strict');
const cp = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { generateCommitMessage, staged, parseStagedChanges, categorize, subject } = require('./helpers/commit-message-world');
const { readStagedChanges } = require(srcPaths.file('git-actions'));

test('nothing staged gives no message', () => {
  assert.equal(generateCommitMessage({ nameStatus: '', numstat: '' }), null);
  assert.equal(generateCommitMessage(), null);
});

test('reads name-status and numstat records, renames included', () => {
  const { nameStatus, numstat } = staged([
    ['M', 'b.js', 3, 1],
    ['R087', 'old name.js', 'a.js', 2, 2],
    ['A', 'c.png', '-'],
  ]);
  assert.deepEqual(parseStagedChanges(nameStatus, numstat), [
    { status: 'renamed', path: 'a.js', oldPath: 'old name.js', added: 2, deleted: 2, binary: false },
    { status: 'modified', path: 'b.js', oldPath: null, added: 3, deleted: 1, binary: false },
    { status: 'added', path: 'c.png', oldPath: null, added: 0, deleted: 0, binary: true },
  ]);
});

test('each file has one category', () => {
  const expected = {
    ci: ['.github/workflows/release.yml', '.github/actions/setup/action.yml', '.gitlab-ci.yml', '.github/dependabot.yml', 'Jenkinsfile'],
    test: ['test/a.js', 'apps/desktop/test/fixtures/a.md', 'src/__tests__/a.ts', 'src/a.test.js', 'src/a.spec.tsx', 'pkg/a_test.go', 'test_a.py'],
    docs: ['README.md', 'docs/guide.html', 'docs/package.json', 'a/b.mdx', 'LICENSE', 'CHANGELOG', 'notes.rst'],
    build: ['package.json', 'apps/desktop/package-lock.json', 'yarn.lock', 'go.sum', 'requirements-dev.txt', 'Dockerfile', 'tsconfig.base.json', 'vite.config.ts', 'electron-builder.yml', 'build/icon.png', 'scripts/after-pack-gh.js', 'scripts/build.sh', 'apps/mobile/app.json'],
    style: ['public/style.css', 'a.scss'],
    config: ['.gitignore', '.vscode/settings.json', 'eslint.config.js', 'jest.config.ts', 'config/app.yml', '.env.example'],
    asset: ['public/logo.png', 'font.woff2', 'a.pdf'],
    source: ['main.js', 'src/App.tsx', 'lib/data.json', 'scripts/sync-shared.mjs', 'latest.js', 'contest/a.js', 'bin/tool', 'gif'],
  };
  for (const [category, paths] of Object.entries(expected)) {
    for (const file of paths) assert.equal(categorize(file), category, file);
  }
  assert.equal(categorize('tool.bin', true), 'asset');
});

test('docs, test, ci, build, style and chore when every file is of that kind', () => {
  assert.equal(
    subject([
      ['M', 'README.md'],
      ['A', 'docs/guide.md'],
    ]),
    'docs: update README.md and add guide.md',
  );
  assert.equal(
    subject([
      ['M', 'apps/desktop/test/a.test.js'],
      ['M', 'apps/desktop/test/b.test.js'],
    ]),
    'test(desktop): update a.test.js and b.test.js',
  );
  assert.equal(subject([['M', '.github/workflows/release.yml']]), 'ci(release): update release.yml');
  assert.equal(
    subject([
      ['M', 'package.json'],
      ['M', 'package-lock.json'],
    ]),
    'build: update package-lock.json and package.json',
  );
  assert.equal(subject([['M', 'apps/desktop/public/style.css', 400, 2]]), 'style(desktop): update style.css');
  assert.equal(subject([['A', '.editorconfig']]), 'chore: add .editorconfig');
  assert.equal(
    subject([
      ['A', 'public/one.png', '-'],
      ['A', 'public/two.png', '-'],
    ]),
    'chore: add one.png and two.png',
  );
});

test('without source files, documentation never wins over another kind', () => {
  assert.equal(
    subject([
      ['M', 'package.json'],
      ['M', 'README.md'],
    ]),
    'build: update package.json',
  );
  assert.equal(
    subject([
      ['M', '.github/workflows/a.yml'],
      ['M', 'README.md'],
    ]),
    'ci: update a.yml',
  );
  assert.equal(
    subject([
      ['M', 'a.css'],
      ['M', 'README.md'],
    ]),
    'style: update a.css',
  );
  assert.equal(
    subject([
      ['A', 'test/a.test.js'],
      ['M', '.editorconfig'],
    ]),
    'test: add a.test.js',
  );
  assert.equal(
    subject([
      ['M', '.editorconfig'],
      ['M', 'README.md'],
    ]),
    'chore: update .editorconfig',
  );
  assert.equal(
    subject([
      ['M', 'package.json'],
      ['M', '.github/workflows/a.yml'],
    ]),
    'build: update package.json',
  );
});

test('a new source file is a feat and names the new files', () => {
  assert.equal(
    subject([
      ['A', 'apps/desktop/commit-message.js', 200],
      ['M', 'apps/desktop/main.js', 1],
      ['A', 'apps/desktop/test/commit-message.test.js', 90],
      ['M', 'apps/desktop/README.md', 3],
    ]),
    'feat(desktop): add commit-message.js',
  );
});

test('a deleted or renamed source file is a refactor', () => {
  assert.equal(subject([['D', 'src/auth/old.js', 0, 40]]), 'refactor(old): remove old.js');
  assert.equal(
    subject([
      ['D', 'src/auth/a.js', 0, 4],
      ['M', 'src/auth/b.js', 1, 1],
    ]),
    'refactor(auth): remove a.js and update b.js',
  );
  assert.equal(
    subject([
      ['R100', 'src/a.js', 'src/b.js'],
      ['M', 'src/c.js', 1, 1],
    ]),
    'refactor: rename a.js to b.js and update c.js',
  );
});

test('modified source files: fix when small, feat when mostly new lines, else refactor', () => {
  assert.equal(subject([['M', 'apps/desktop/git.js', 10, 20]]), 'fix(git): update git.js');
  assert.equal(subject([['M', 'apps/desktop/git.js', 11, 20]]), 'refactor(git): update git.js');
  assert.equal(subject([['M', 'apps/desktop/git.js', 90, 30]]), 'feat(git): update git.js');
  assert.equal(subject([['M', 'apps/desktop/git.js', 89, 30]]), 'refactor(git): update git.js');
  // The tests and documents that come with a change do not count.
  assert.equal(
    subject([
      ['M', 'src/a.js', 2, 2],
      ['A', 'test/a.test.js', 300],
    ]),
    'fix: update a.js',
  );
  // Style sheets count with the code.
  assert.equal(
    subject([
      ['M', 'src/a.js', 2, 2],
      ['M', 'src/a.css', 60, 0],
    ]),
    'feat: update a.css and a.js',
  );
});

test('a mode change alone is a chore', () => {
  assert.equal(subject([['M', 'bin/run.sh', 0, 0]]), 'chore(run): update run.sh');
});

// --- Against a real repository ---------------------------------------------

function repository(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'commit-message-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const git = (...args) => cp.execFileSync('git', args, { cwd: dir, encoding: 'utf8' });
  git('init', '-q', '-b', 'main', '.');
  git('config', 'user.email', 'test@example.com');
  git('config', 'user.name', 'Test');
  const write = (file, content) => {
    fs.mkdirSync(path.dirname(path.join(dir, file)), { recursive: true });
    fs.writeFileSync(path.join(dir, file), content);
  };
  return { dir, git, write };
}

test('reads the staged changes of a repository, before its first commit too', async (t) => {
  const { dir, git, write } = repository(t);
  assert.equal(generateCommitMessage(await readStagedChanges(dir)), null);

  write('src/a.js', 'one\ntwo\n');
  write('untracked.js', 'x\n');
  git('add', 'src/a.js');
  const result = generateCommitMessage(await readStagedChanges(dir));
  assert.equal(result.message, 'feat(a): add a.js');
});

test('reads renames and binary files whatever the repository settings, from a subfolder too', async (t) => {
  const { dir, git, write } = repository(t);
  const lines = Array.from({ length: 20 }, (_, i) => `line ${i}`).join('\n');
  write('src/old name.js', `${lines}\n`);
  write('image.png', Buffer.from([0, 1, 2]));
  write('lib/keep.js', 'k\n');
  git('add', '-A');
  git('commit', '-qm', 'start');
  git('config', 'diff.renames', 'false');
  git('config', 'diff.relative', 'true');
  git('config', 'diff.noprefix', 'true');
  git('mv', 'src/old name.js', 'src/new name.js');
  write('image.png', Buffer.from([0, 3]));
  git('add', '-A');
  // Not staged: it must not be read.
  write('lib/keep.js', 'changed\n');

  const changes = await readStagedChanges(path.join(dir, 'lib'));
  assert.deepEqual(parseStagedChanges(changes.nameStatus, changes.numstat), [
    { status: 'modified', path: 'image.png', oldPath: null, added: 0, deleted: 0, binary: true },
    { status: 'renamed', path: 'src/new name.js', oldPath: 'src/old name.js', added: 0, deleted: 0, binary: false },
  ]);
  assert.match(changes.diff, /rename to src\/new name\.js/);
  assert.equal(generateCommitMessage(changes).subject, 'refactor: rename old name.js to new name.js');
});

test('a reformatted file in a repository is style', async (t) => {
  const { dir, git, write } = repository(t);
  write('a.js', 'if (x) { y(); }\n');
  git('add', '-A');
  git('commit', '-qm', 'start');
  write('a.js', 'if (x) {\n  y();\n}\n');
  git('add', '-A');
  assert.equal(generateCommitMessage(await readStagedChanges(dir)).subject, 'style(a): update a.js');
});
