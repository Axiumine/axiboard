// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Stryker test runner of the node:test suite (testing/stryker/), against a small project whose module is written
// as Stryker's instrumenter leaves one: it counts the mutants it reaches, and switches on the one it is told.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const CODE = `
const space = globalThis.__stryker__ || (globalThis.__stryker__ = {});
if (space.activeMutant === undefined && globalThis.process) space.activeMutant = process.env.__STRYKER_ACTIVE_MUTANT__;
function active(id) {
  const cov = space.mutantCoverage || (space.mutantCoverage = { static: {}, perTest: {} });
  cov.static[id] = (cov.static[id] || 0) + 1;
  if (space.activeMutant !== id) return false;
  if (space.hitCount !== undefined && ++space.hitCount > space.hitLimit) throw new Error('hit limit');
  return true;
}
exports.double = (x) => (active('1') ? x + x + 1 : x * 2);
exports.unchecked = () => (active('2') ? 2 : 1);
exports.count = (n) => { let i = 0; while (i < n) { if (!active('3')) i++; } return i; };
exports.wait = () => (active('4') ? new Promise(() => setInterval(() => {}, 1000)) : Promise.resolve());
`;

const CODE_TEST = `
const test = require('node:test');
const assert = require('node:assert/strict');
const code = require('../code.js');
test('double', () => assert.equal(code.double(2), 4));
test('count', () => assert.equal(code.count(3), 3));
test('wait', () => code.wait());
`;

// Reaches mutant 2 in a process of its own, and checks nothing of what it gives; fails on mutant 1, as the other does.
const CHILD_TEST = `
const test = require('node:test');
const assert = require('node:assert/strict');
const { execFileSync } = require('node:child_process');
test('child', () => {
  execFileSync(process.execPath, ['-e', "require('./code.js').unchecked()"]);
  assert.equal(require('../code.js').double(3), 6);
});
`;

// Runs the module in a vm context, which has no process of its own to read the mutant from.
const VM_TEST = `
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
test('in a vm context', () => {
  const context = vm.createContext({ exports: {} });
  assert.equal(vm.runInContext(fs.readFileSync('code.js', 'utf8') + 'exports.double(4)', context), 8);
});
`;

const FILES = ['test/child.test.js', 'test/code.test.js'];
const VM = 'test/vm.test.js';

function project(t) {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'ax-stryker-')));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  fs.mkdirSync(path.join(root, 'test'));
  fs.mkdirSync(path.join(root, 'testing'));
  fs.writeFileSync(path.join(root, 'testing', 'tsconfig.node-tests.json'), '{}');
  fs.writeFileSync(path.join(root, 'code.js'), CODE);
  fs.writeFileSync(path.join(root, 'test', 'code.test.js'), CODE_TEST);
  fs.writeFileSync(path.join(root, 'test', 'child.test.js'), CHILD_TEST);
  fs.writeFileSync(path.join(root, VM), VM_TEST);
  return root;
}

/** The runner as Stryker starts it: in the folder of the project. */
async function runnerIn(root, t) {
  const { NodeTestRunner } = await import('../testing/stryker/node-test-runner.mts');
  const before = process.cwd();
  process.chdir(root);
  const runner = new NodeTestRunner({ nodeTest: { testFiles: [...FILES, VM] } });
  process.chdir(before);
  t.after(() => runner.dispose());
  await runner.init();
  return runner;
}

test('the Stryker runner of the node:test suite', async (t) => {
  const { DryRunStatus, MutantRunStatus, TestStatus } = await import('@stryker-mutator/api/test-runner');
  const root = project(t);
  const runner = await runnerIn(root, t);
  const run = (id, more = {}) => runner.mutantRun({ activeMutant: { id, fileName: path.join(root, 'code.js') }, testFilter: FILES, timeout: 90_000, disableBail: false, ...more });

  await t.test('the dry run says which mutants each file reaches, a child process of it too', async () => {
    const dry = await runner.dryRun({ timeout: 90_000, disableBail: false, coverageAnalysis: 'perTest' });
    assert.equal(dry.status, DryRunStatus.Complete);
    assert.deepEqual(
      dry.tests.map((r) => [r.id, r.status]),
      [...FILES, VM].map((file) => [file, TestStatus.Success]),
    );
    const reached = dry.mutantCoverage.perTest;
    assert.deepEqual(Object.keys(reached['test/child.test.js']).sort(), ['1', '2']);
    assert.deepEqual(Object.keys(reached['test/code.test.js']).sort(), ['1', '3', '4']);
    assert.deepEqual(Object.keys(reached[VM]), ['1']);
  });

  await t.test('a mutant is on in a vm context too', async () => {
    const result = await run('1', { testFilter: [VM] });
    assert.equal(result.status, MutantRunStatus.Killed);
  });

  await t.test('a mutant is killed by the first file that fails, the one named after the module', async () => {
    const result = await run('1');
    assert.equal(result.status, MutantRunStatus.Killed);
    assert.deepEqual(result.killedBy, ['test/code.test.js']);
    assert.equal(result.nrOfTests, 1);
    assert.match(result.failureMessage, /double/);
  });

  await t.test('with bail off, every file runs', async () => {
    const result = await run('1', { disableBail: true });
    assert.deepEqual(result.killedBy, ['test/code.test.js', 'test/child.test.js']);
  });

  await t.test('a mutant no file checks survives', async () => {
    const result = await run('2', { testFilter: ['test/child.test.js'] });
    assert.equal(result.status, MutantRunStatus.Survived);
    assert.equal(result.nrOfTests, 1);
  });

  await t.test('a loop without end stops at the hit limit', async () => {
    const result = await run('3', { testFilter: ['test/code.test.js'], hitLimit: 100 });
    assert.equal(result.status, MutantRunStatus.Timeout);
    assert.match(result.reason, /hit limit/);
  });

  await t.test('a file that never ends runs out of time', async () => {
    const result = await run('4', { testFilter: ['test/code.test.js'], timeout: 3000 });
    assert.equal(result.status, MutantRunStatus.Timeout);
    assert.match(result.reason, /timed out/);
  });
});

test('the Stryker runner asks for the list of the test files', async () => {
  const { NodeTestRunner } = await import('../testing/stryker/node-test-runner.mts');
  assert.throws(() => new NodeTestRunner({}), /nodeTest\.testFiles/);
});
