// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What a branch changed that a person should look at (src/common/checks): the risks, the tests that are gone, the
// findings told to a session, and where the work is measured from.
const test = require('node:test');
const assert = require('node:assert/strict');
const paths = require('../testing/paths');

const { branchRisks, removedTestsOf } = require(paths.file('src/common/checks/branch-risks.ts'));
const { findingsCount, findingsText } = require(paths.file('shared/src/agents-quality-checks.ts'));
const { isTestMaterial } = require(paths.file('src/common/checks/test-material.ts'));
const { DEFAULT_BASES, measuresFrom } = require(paths.file('src/common/checks/default-bases.ts'));

const facts = (more = {}) => ({ dependencies: [], scripts: [], version: [], modes: [], ...more });
const change = (status, path, from) => ({ status, path, ...(from ? { from } : {}) });
const textsOf = (risks) => risks.map((one) => one.text);

test('a test that is deleted or renamed to something that is no test is gone; a test moved to a test is not', () => {
  const gone = removedTestsOf([change('D', 'test/a.test.js'), change('D', 'src/a.js'), change('R', 'src/b.js', 'test/b.test.js'), change('R', 'test/c2.test.js', 'test/c.test.js'), change('R', 'src/d2.js', 'src/d.js'), change('M', 'test/e.test.js'), change('R', 'src/f.js')]);
  assert.deepEqual(gone, ['test/a.test.js', 'test/b.test.js']);
});

test('an ordinary change raises nothing', () => {
  assert.deepEqual(branchRisks([change('M', 'src/a.js'), change('A', 'src/b.js')], facts()), []);
});

test('a reason of a path names the files that set it off', () => {
  const risks = branchRisks([change('M', '.github/workflows/ci.yml'), change('M', '.github/dependabot.yml'), change('M', 'src/a.js')], facts());
  assert.deepEqual(risks, [{ text: 'CI or workflow files changed.', files: ['.github/workflows/ci.yml', '.github/dependabot.yml'] }]);
});

test('dependencies and version found in package.json name those files, and a lock file names itself', () => {
  const byFacts = branchRisks([change('M', 'package.json')], facts({ dependencies: ['package.json'], version: ['web/package.json'] }));
  assert.deepEqual(byFacts, [
    { text: 'Dependencies changed.', files: ['package.json'] },
    { text: 'The version of package.json changed (a release).', files: ['web/package.json'] },
  ]);
  const byLock = branchRisks([change('M', 'yarn.lock')], facts({ dependencies: ['package.json'] }));
  assert.deepEqual(byLock, [{ text: 'Dependencies changed.', files: ['yarn.lock'] }]);
});

test('configuration of the checks, scripts, removed tests, deletions and permissions are each said with their files', () => {
  const risks = branchRisks([change('M', 'tsconfig.json'), change('D', 'test/a.test.js'), change('D', 'src/old.js'), change('D', 'conftest.py'), change('M', 'run.sh')], facts({ scripts: ['package.json'], modes: ['run.sh'] }));
  assert.deepEqual(textsOf(risks), ['Files that configure the checks changed.', 'The scripts of package.json changed.', 'Test files were removed.', 'Files were deleted.', 'The permissions of files changed.']);
  assert.deepEqual(risks[0].files, ['tsconfig.json', 'conftest.py']);
  assert.deepEqual(risks[2].files, ['test/a.test.js']);
  // A deleted file that another reason names already is not said twice.
  assert.deepEqual(risks[3].files, ['src/old.js']);
});

test('a protected file that a reason of its own names already is not listed again with the checks', () => {
  const risks = branchRisks([change('M', '.githooks/pre-push')], facts());
  assert.deepEqual(textsOf(risks), ['The git hooks changed.']);
});

test('the findings are one line each, what got weaker and the test files that were deleted', () => {
  const report = { weakened: [{ file: 'test/a.test.js', what: 'removed 2 asserts' }], removedTests: ['test/b.test.js'] };
  assert.equal(findingsText(report), 'In test/a.test.js you removed 2 asserts: restore them or explain.\nYou deleted the test file test/b.test.js: restore it or explain.');
  assert.equal(findingsText({ weakened: [], removedTests: [] }), '');
  assert.equal(findingsCount({ risks: [{}, {}], weakened: [{}] }), 3);
});

test('a helper or a fixture in a folder of tests belongs to the tests, whatever its extension', () => {
  for (const file of ['test/fixtures/data.json', 'src/__snapshots__/a.snap', 'e2e/page.html', 'pkg/testdata/x.bin', 'src/a.test.ts']) assert.equal(isTestMaterial(file), true, file);
  for (const file of ['src/a.ts', 'latest/build.json', 'docs/testing.md']) assert.equal(isTestMaterial(file), false, file);
});

test('a local branch that is checked out, or that holds the commit asked about, says nothing of the main line', () => {
  assert.ok(DEFAULT_BASES.includes('origin/main') && DEFAULT_BASES.includes('main'));
  assert.equal(measuresFrom('origin/main', 'abc', { current: 'origin/main', commit: 'abc' }), true);
  assert.equal(measuresFrom('main', 'abc', { current: 'work', commit: '' }), true);
  assert.equal(measuresFrom('main', 'abc', { current: 'main', commit: '' }), false);
  assert.equal(measuresFrom('main', 'abc', { current: 'work', commit: 'abc' }), false);
});
