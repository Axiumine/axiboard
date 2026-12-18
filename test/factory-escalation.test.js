// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
const srcPaths = require('../testing/paths');
const test = require('node:test');
const assert = require('node:assert/strict');
const E = require(srcPaths.file('src/common/factory/escalation.ts'));

const PKG = { dependencies: false, scripts: false };
const mod = (...paths) => paths.map((path) => ({ status: 'M', path }));
const reasons = (paths, pkg = PKG) => E.mandatoryEscalations(mod(...paths), pkg);

test('matchesGlob: * stays inside one segment', () => {
  assert.equal(E.matchesGlob('src/a.ts', 'src/*.ts'), true);
  assert.equal(E.matchesGlob('src/a/b.ts', 'src/*.ts'), false);
  assert.equal(E.matchesGlob('src/a.ts', 'src/a*'), true);
  assert.equal(E.matchesGlob('src/abc.ts', 'src/a*c.ts'), true);
  assert.equal(E.matchesGlob('src/abcabc.ts', 'src/a*c.ts'), true, 'backtracks over the first c');
  assert.equal(E.matchesGlob('src/abd.ts', 'src/a*c.ts'), false);
  assert.equal(E.matchesGlob('src/ab', 'src/a*b*'), true, 'a star may match nothing at the end');
  assert.equal(E.matchesGlob('src', 'src/*'), false);
});

test('matchesGlob: ** crosses segments, none included', () => {
  assert.equal(E.matchesGlob('.github/workflows/ci.yml', '.github/**'), true);
  assert.equal(E.matchesGlob('.github/ci.yml', '.github/**'), true);
  assert.equal(E.matchesGlob('.githubx/ci.yml', '.github/**'), false);
  assert.equal(E.matchesGlob('a/b/migrations/001.sql', '**/migrations/**'), true);
  assert.equal(E.matchesGlob('migrations/001.sql', '**/migrations/**'), true);
  assert.equal(E.matchesGlob('a/b/c.sql', '**/*.sql'), true);
  assert.equal(E.matchesGlob('c.sql', '**/*.sql'), true);
  assert.equal(E.matchesGlob('a/b/c.txt', '**/*.sql'), false);
  assert.equal(E.matchesGlob('a/b', '**'), true);
});

test('matchesGlob: a dot is literal, at the start of a name too', () => {
  assert.equal(E.matchesGlob('.knip-baseline.json', '.*-baseline.json'), true);
  assert.equal(E.matchesGlob('xknip-baseline.json', '.*-baseline.json'), false);
  assert.equal(E.matchesGlob('a-baseline.json', '.*-baseline.json'), false);
  assert.equal(E.matchesGlob('.hidden', '.hidden'), true);
  assert.equal(E.matchesGlob('xhidden', '.hidden'), false);
  assert.equal(E.matchesGlob('local.sh', 'local.sh'), true);
  assert.equal(E.matchesGlob('localxsh', 'local.sh'), false);
});

test('protectedChanges: modified, deleted and renamed files count, added ones never', () => {
  const globs = ['.githooks/**', '.*-baseline.json', 'local.sh'];
  const changes = [
    { status: 'M', path: '.githooks/pre-push' },
    { status: 'A', path: '.githooks/new-hook' },
    { status: 'D', path: 'local.sh' },
    { status: 'R100', path: '.knip-baseline.json' },
    { status: 'M', path: 'src/index.ts' },
    { status: 'C75', path: '.githooks/pre-commit' },
  ];
  assert.deepEqual(E.protectedChanges(changes, globs), [
    '.githooks/pre-push',
    'local.sh',
    '.knip-baseline.json',
    '.githooks/pre-commit',
  ]);
});

test('protectedChanges: each path once, nothing for no globs or no changes', () => {
  const twice = [
    { status: 'M', path: 'local.sh' },
    { status: 'D', path: 'local.sh' },
  ];
  assert.deepEqual(E.protectedChanges(twice, ['local.sh']), ['local.sh']);
  assert.deepEqual(E.protectedChanges(twice, []), []);
  assert.deepEqual(E.protectedChanges([], ['local.sh']), []);
});

test('mandatoryEscalations: nothing for an ordinary change', () => {
  assert.deepEqual(reasons(['src/a.ts', 'README.md', 'src/authors.ts', 'src/classes.ts']), []);
  assert.deepEqual(E.mandatoryEscalations([], PKG), []);
});

test('mandatoryEscalations: one reason for each kind of change', () => {
  assert.deepEqual(reasons(['.github/workflows/ci.yml']), ['CI or workflow files changed.']);
  assert.deepEqual(reasons(['package-lock.json']), ['Dependencies changed.']);
  assert.deepEqual(reasons(['companion/bun.lock']), ['Dependencies changed.']);
  assert.deepEqual(reasons(['db/migrations/001.ts']), ['A database migration changed.']);
  assert.deepEqual(reasons(['schema.sql']), ['A database migration changed.']);
  assert.deepEqual(reasons(['shared/src/remote-protocol.ts']), ['The remote protocol changed.']);
  assert.deepEqual(reasons(['.knip-baseline.json']), ['A quality baseline or lint suppression file changed.']);
  assert.deepEqual(reasons(['eslint-suppressions.json']), ['A quality baseline or lint suppression file changed.']);
  assert.deepEqual(reasons(['LICENSE']), ['The licence changed.']);
  assert.deepEqual(reasons(['scripts/third-party-extra.js']), ['The licence changed.']);
});

test('mandatoryEscalations: sensitive words in any segment, plural or inside a name', () => {
  const sensitive =
    'A security-sensitive path changed (auth, login, payment, billing, permissions, credentials, secrets).';
  for (const path of [
    'src/auth/session.ts',
    'src/main/Login.ts',
    'src/payment-form.tsx',
    'src/billing.ts',
    'src/permissions/index.ts',
    'src/credentials.ts',
    'config/secrets.json',
    'src/user_auth.ts',
  ]) {
    assert.deepEqual(reasons([path]), [sensitive], path);
  }
});

test('mandatoryEscalations: the package.json dependencies flag alone is a reason, scripts are not', () => {
  assert.deepEqual(reasons(['src/a.ts'], { dependencies: true, scripts: false }), ['Dependencies changed.']);
  assert.deepEqual(reasons(['src/a.ts'], { dependencies: false, scripts: true }), []);
});

test('mandatoryEscalations: added files count, reasons come in a fixed order and once each', () => {
  const changes = [
    { status: 'A', path: 'src/auth/new.ts' },
    { status: 'M', path: 'LICENSE' },
    { status: 'M', path: 'yarn.lock' },
    { status: 'M', path: 'package-lock.json' },
    { status: 'D', path: '.github/dependabot.yml' },
    { status: 'M', path: 'a/migrations/2.sql' },
  ];
  assert.deepEqual(E.mandatoryEscalations(changes, { dependencies: true, scripts: false }), [
    'CI or workflow files changed.',
    'Dependencies changed.',
    'A database migration changed.',
    'The licence changed.',
    'A security-sensitive path changed (auth, login, payment, billing, permissions, credentials, secrets).',
  ]);
});
