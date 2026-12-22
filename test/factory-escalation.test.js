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

test('protectedChanges: modified, deleted, renamed, copied and added files all count', () => {
  const globs = ['.githooks/**', '.*-baseline.json', 'local.sh', '.github/**', '.claude/**'];
  const changes = [
    { status: 'M', path: '.githooks/pre-push' },
    { status: 'A', path: '.githooks/new-hook' },
    { status: 'D', path: 'local.sh' },
    { status: 'R', path: 'old/baseline.json', from: '.knip-baseline.json' },
    { status: 'M', path: 'src/index.ts' },
    { status: 'C', path: '.githooks/pre-commit', from: 'docs/pre-commit' },
    { status: 'A', path: '.claude/settings.json' },
  ];
  assert.deepEqual(E.protectedChanges(changes, globs), [
    '.githooks/pre-push',
    '.githooks/new-hook',
    'local.sh',
    '.knip-baseline.json',
    '.githooks/pre-commit',
    '.claude/settings.json',
  ]);
});

test('protectedChanges: a rename into a protected path, and one out of it, are both seen', () => {
  const globs = ['.github/**'];
  assert.deepEqual(E.protectedChanges([{ status: 'R', path: '.github/workflows/ci.yml', from: 'docs/ci.md' }], globs), ['.github/workflows/ci.yml']);
  assert.deepEqual(E.protectedChanges([{ status: 'R', path: 'docs/ci.md', from: '.github/workflows/ci.yml' }], globs), ['.github/workflows/ci.yml']);
  assert.deepEqual(E.protectedChanges([{ status: 'R', path: '.github/b.yml', from: '.github/a.yml' }], globs), ['.github/b.yml', '.github/a.yml']);
  assert.deepEqual(E.protectedChanges([{ status: 'C', path: 'docs/b.md', from: 'docs/a.md' }], globs), []);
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
  assert.deepEqual(reasons(['shared/src/plan-parser.ts']), ['The shared modules (shared/) changed: both apps use them.']);
  assert.deepEqual(reasons(['.githooks/pre-push']), ['The git hooks changed.']);
  assert.deepEqual(reasons(['scripts/sign-mac.mjs']), ['A signing script changed.']);
  assert.deepEqual(reasons(['scripts/other.mjs', 'companion/shared/x.ts']), []);
  assert.deepEqual(reasons(['.knip-baseline.json']), ['A quality baseline or lint suppression file changed.']);
  assert.deepEqual(reasons(['eslint-suppressions.json']), ['A quality baseline or lint suppression file changed.']);
  assert.deepEqual(reasons(['LICENSE']), ['The licence changed.']);
  assert.deepEqual(reasons(['scripts/third-party-extra.js']), ['The licence changed.']);
});

test('mandatoryEscalations: deploy and hosting configuration, at the root or in a folder', () => {
  const deploy = 'Deploy or hosting configuration changed.';
  for (const path of [
    'Dockerfile', 'api/Dockerfile.prod', 'docker-compose.yml', 'infra/docker-compose.prod.yaml', 'fly.toml', 'web/vercel.json',
    'netlify.toml', 'ops/deploy/run.sh',
  ]) {
    assert.deepEqual(reasons([path]), [deploy], path);
  }
  assert.deepEqual(reasons(['docs/deployment.md', 'src/dockerfile-notes.ts']), []);
});

test('mandatoryEscalations: the package.json version flag is a release, scripts alone are not', () => {
  assert.deepEqual(reasons(['src/a.ts'], { dependencies: false, scripts: false, version: true }), ['The version of package.json changed (a release).']);
  assert.deepEqual(reasons(['src/a.ts'], { dependencies: false, scripts: false, version: false }), []);
});

test('mandatoryEscalations: a rename is judged at both paths', () => {
  const from = (old, path) => [{ status: 'R', path, from: old }];
  assert.deepEqual(E.mandatoryEscalations(from('scripts/x.js', '.github/workflows/ci.yml'), PKG), ['CI or workflow files changed.']);
  assert.deepEqual(E.mandatoryEscalations(from('.github/workflows/ci.yml', 'docs/ci.md'), PKG), ['CI or workflow files changed.']);
  assert.deepEqual(E.mandatoryEscalations(from('src/x.ts', 'shared/src/remote-protocol.ts'), PKG), ['The remote protocol changed.']);
  assert.deepEqual(E.mandatoryEscalations(from('db/migrations/1.sql', 'old/1.txt'), PKG), ['A database migration changed.']);
  assert.deepEqual(E.mandatoryEscalations(from('src/auth.ts', 'src/session.ts'), PKG), [
    'A security-sensitive path changed (auth, login, payment, billing, permissions, credentials, secrets).',
  ]);
  assert.deepEqual(E.mandatoryEscalations(from('src/a.ts', 'src/b.ts'), PKG), []);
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

test('mandatoryEscalations: camelCase and PascalCase names are split into words, and the longer words count', () => {
  const sensitive =
    'A security-sensitive path changed (auth, login, payment, billing, permissions, credentials, secrets).';
  for (const path of [
    'src/components/LoginForm.tsx',
    'src/AuthProvider.tsx',
    'src/renderer/PaymentSheet.tsx',
    'src/BillingPage.tsx',
    'src/main/remoteAuth.ts',
    'src/secretStore.ts',
    'src/authentication.ts',
    'src/oauth.ts',
    'src/AUTHProvider.ts',
    'src/getAuthToken.ts',
    'src/jwt-verify.ts',
    'src/Keychain.ts',
    'src/user/passwordReset.ts',
    'src/authorization/index.ts',
  ]) {
    assert.deepEqual(reasons([path]), [sensitive], path);
  }
  assert.deepEqual(reasons(['src/Author.ts', 'src/loginform.ts', 'src/AuthorCard.tsx', 'src/sessionList.ts']), []);
});

test('mandatoryEscalations: the package manager and submodule configuration, at the root or below', () => {
  const reason = 'The package manager or submodule configuration changed (.npmrc, .yarnrc, .gitmodules).';
  for (const path of ['.gitmodules', '.yarnrc.yml', 'web/.yarnrc', '.pnpmfile.cjs']) assert.deepEqual(reasons([path]), [reason], path);
  // An .npmrc can hold a token too.
  for (const path of ['.npmrc', 'companion/.npmrc']) assert.deepEqual(reasons([path]), [reason, 'A file that may hold secrets changed (.env, keys, certificates, credentials).'], path);
  assert.deepEqual(reasons(['docs/npmrc.md']), []);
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
    { status: 'M', path: '.githooks/pre-push' },
    { status: 'M', path: 'shared/src/x.ts' },
    { status: 'M', path: 'Dockerfile' },
    { status: 'M', path: 'scripts/sign-mac.mjs' },
  ];
  assert.deepEqual(E.mandatoryEscalations(changes, { dependencies: true, scripts: false, version: true }), [
    'CI or workflow files changed.',
    'The git hooks changed.',
    'Dependencies changed.',
    'A database migration changed.',
    'The shared modules (shared/) changed: both apps use them.',
    'Deploy or hosting configuration changed.',
    'A signing script changed.',
    'The version of package.json changed (a release).',
    'The licence changed.',
    'A security-sensitive path changed (auth, login, payment, billing, permissions, credentials, secrets).',
  ]);
});

test('mandatoryEscalations: shared/ and companion/ in the same change are one reason, each alone is not', () => {
  const together = 'The change touches shared/ and companion/ together.';
  const shared = 'The shared modules (shared/) changed: both apps use them.';
  assert.deepEqual(reasons(['shared/src/a.ts', 'companion/src/b.ts']), [shared, together]);
  assert.deepEqual(reasons(['companion/src/b.ts']), []);
  assert.deepEqual(reasons(['shared/src/a.ts']), [shared]);
  assert.deepEqual(reasons(['src/a.ts', 'companion/README.md', 'docs/shared/x.md']), []);
  // a rename from one into the other counts at both paths
  const moved = [{ status: 'R', path: 'companion/src/a.ts', from: 'shared/src/a.ts' }];
  assert.deepEqual(E.mandatoryEscalations(moved, PKG), [shared, together]);
});

test('mandatoryEscalations: a change of sharedRef, and a submodule that moves, are reasons of their own', () => {
  assert.deepEqual(E.mandatoryEscalations([], { ...PKG, sharedRef: true }), ['The pin of shared/ (sharedRef) changes.']);
  assert.deepEqual(E.mandatoryEscalations([], { ...PKG, submodules: true }), ['A submodule moves to another commit.']);
  assert.deepEqual(E.mandatoryEscalations([], { ...PKG, sharedRef: false, submodules: false }), []);
  assert.deepEqual(E.mandatoryEscalations(mod('shared/src/a.ts', 'companion/package.json'), { ...PKG, sharedRef: true, submodules: true }), [
    'The shared modules (shared/) changed: both apps use them.',
    'The change touches shared/ and companion/ together.',
    'The pin of shared/ (sharedRef) changes.',
    'A submodule moves to another commit.',
  ]);
});

test('the manifests of the other ecosystems the factory detects escalate as dependencies, at any depth, and a source file of them does not', () => {
  for (const file of [
    'requirements.txt', 'svc/requirements-dev.txt', 'Pipfile', 'pyproject.toml', 'setup.py', 'Cargo.toml', 'crates/a/Cargo.toml', 'go.mod', 'services/api/go.mod',
    'pom.xml', 'build.gradle', 'app/build.gradle.kts', 'Gemfile', 'composer.json',
  ]) {
    assert.deepEqual(reasons([file]), ['Dependencies changed.'], file);
  }
  for (const file of ['src/main.rs', 'main.go', 'app.py', 'docs/requirements.md']) assert.deepEqual(reasons([file]), [], file);
});

test('mandatoryEscalations: a file that may hold secrets, at either side of a rename; a template is not one', () => {
  const secret = 'A file that may hold secrets changed (.env, keys, certificates, credentials).';
  for (const path of ['.env', 'app/.env.local', 'certs/server.pem', 'keys/id_ed25519', '.ENV', 'certs/server.key', 'android/app.keystore']) assert.deepEqual(reasons([path]), [secret], path);
  assert.deepEqual(E.mandatoryEscalations([{ status: 'R', path: 'config.txt', from: 'prod.env' }], PKG), [secret]);
  assert.deepEqual(reasons(['.env.example', 'docs/pem.md']), []);
});

test('mandatoryEscalations: a deleted test file, or one renamed out of the tests, unless the folder says no', () => {
  const removed = (changes, folder) => E.mandatoryEscalations(changes, PKG, folder);
  for (const path of ['test/foo.test.js', 'tests/a.py', 'src/__tests__/a.tsx', 'src/a.spec.ts', 'pkg/a_test.go', 'test_a.py',
    'app/tests.py', 'tests.py', 'test.py', 'test.js', 'src/foo-test.js', 'src/foo-spec.js']) {
    assert.deepEqual(removed([{ status: 'D', path }]), [`Test files were removed (${path}).`], path);
  }
  assert.deepEqual(removed([{ status: 'R', path: 'old/foo.js.bak', from: 'test/foo.test.js' }], {}), ['Test files were removed (test/foo.test.js).']);
  const kept = [
    { status: 'M', path: 'test/a.test.js' }, { status: 'A', path: 'test/b.test.js' }, { status: 'D', path: 'src/a.js' }, { status: 'D', path: 'test/fixtures/a.json' },
    { status: 'R', path: 'test/c.test.js', from: 'src/c.test.js' }, { status: 'R', path: 'src/e.js', from: 'src/d.js' }, { status: 'C', path: 'src/f.js', from: 'test/f.js' },
  ];
  assert.deepEqual(removed(kept, { askOnTestRemoval: true }), []);
  for (const path of ['latest.py', 'src/contest.js', 'src/attest-build.js', 'docs/test.md']) assert.deepEqual(removed([{ status: 'D', path }]), [], path);
  assert.deepEqual(removed([{ status: 'D', path: 'test/a.test.js' }], { askOnTestRemoval: false }), []);
});

test('mandatoryEscalations: the reason names five removed tests and counts the rest, after the other reasons', () => {
  const changes = [{ status: 'M', path: 'LICENSE' }, ...[1, 2, 3, 4, 5, 6, 7].map((n) => ({ status: 'D', path: `test/${n}.js` }))];
  assert.deepEqual(E.mandatoryEscalations(changes, PKG), [
    'The licence changed.', 'Test files were removed (test/1.js, test/2.js, test/3.js, test/4.js, test/5.js and 2 more).',
  ]);
});
