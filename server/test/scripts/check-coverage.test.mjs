// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// scripts/check-coverage.mjs: every file at 100%, a file of types alone left out.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { main, typesOnly } from '../../scripts/check-coverage.mjs';

const SCRIPT = fileURLToPath(new URL('../../scripts/check-coverage.mjs', import.meta.url));

function project(t, files) {
  const root = mkdtempSync(join(tmpdir(), 'axiboard-coverage-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  mkdirSync(join(root, 'coverage'));
  for (const [name, text] of Object.entries(files)) writeFileSync(join(root, name), text);
  return root;
}

const count = (total, covered) => ({ total, covered });
const entry = (lines, branches = count(0, 0), functions = count(0, 0)) => ({ lines, branches, functions });

function run(root, summary) {
  if (summary) writeFileSync(join(root, 'coverage', 'coverage-summary.json'), JSON.stringify(summary));
  const said = [];
  const status = main(root, { out: (line) => said.push(line), err: (line) => said.push(line) });
  return { status, said };
}

test('a file of types alone has no code', (t) => {
  const root = project(t, {
    'types.ts': "// SPDX\nimport type { A } from './a';\nexport interface B { a: A }\n",
    'view.tsx': 'export const View = () => <box />;\n',
    'script.mjs': '',
  });
  assert.equal(typesOnly(join(root, 'types.ts')), true);
  assert.equal(typesOnly(join(root, 'view.tsx')), false);
  assert.equal(typesOnly(join(root, 'script.mjs')), false);
});

test('every file at 100% passes; one below is named with what it leaves', (t) => {
  const root = project(t, { 'a.ts': 'export const a = 1;\n', 'types.ts': 'export type B = string;\n' });
  const a = join(root, 'a.ts');
  const types = join(root, 'types.ts');
  assert.deepEqual(run(root, { total: entry(count(9, 0)), [a]: entry(count(1, 1)), [types]: entry(count(1, 0)) }), {
    status: 0,
    said: ['coverage ok: 2 files, every one at 100% lines, branches and functions'],
  });
  assert.deepEqual(run(root, { [a]: entry(count(3, 1), count(2, 1), count(1, 1)) }), {
    status: 1,
    said: ['BELOW a.ts: uncovered lines 2, branches 1', 'coverage FAILED: 1 file(s) of server/ below 100% or not measured. coverage/ has the report.'],
  });
});

test('a file below is named with the lines the lcov report has as not run', (t) => {
  const root = project(t, { 'a.ts': 'export const a = 1;\n' });
  const record = `TN:\nend_of_record\nTN:\nSF:a.ts\nDA:1,1\nDA:3,0\nBRDA:2,0,0,4\nBRDA:2,0,1,0\nBRDA:3,1,0,-\nend_of_record\n`;
  writeFileSync(join(root, 'coverage', 'lcov.info'), record);
  const { said } = run(root, { [join(root, 'a.ts')]: entry(count(2, 1), count(3, 1)) });
  assert.equal(said[0], 'BELOW a.ts: uncovered lines 1, branches 2 (line 3, 2)');
});

test('the lcov report loses the files of types alone', (t) => {
  const root = project(t, { 'a.ts': 'export const a = 1;\n', 'types.ts': 'export type B = string;\n' });
  const record = (file) => `TN:\nSF:${file}\nDA:1,1\nend_of_record\n`;
  writeFileSync(join(root, 'coverage', 'lcov.info'), record('a.ts') + record('types.ts'));
  run(root, { [join(root, 'a.ts')]: entry(count(1, 1)) });
  assert.equal(readFileSync(join(root, 'coverage', 'lcov.info'), 'utf8'), record('a.ts'));
});

test('a source of src/ or scripts/ that the summary does not name fails, but a test, a declaration or types', (t) => {
  const root = project(t, { 'a.ts': 'export const a = 1;\n' });
  mkdirSync(join(root, 'src', 'deep'), { recursive: true });
  for (const [file, text] of Object.entries({ 'deep/b.cjs': 'module.exports = 1;\n', 'c.test.ts': 'export const c = 1;\n', 'd.d.ts': 'export declare const d: number;\n', 'e.mts': 'export type E = 1;\n', 'f.css': '' })) {
    writeFileSync(join(root, 'src', file), text);
  }
  const { status, said } = run(root, { [join(root, 'a.ts')]: entry(count(1, 1)) });
  assert.equal(status, 1);
  assert.equal(said[0], `NOT MEASURED ${join('src', 'deep', 'b.cjs')}: .c8rc.json does not read it`);
  assert.equal(said.length, 2);
});

test('no summary, or one with no file, is not a pass', (t) => {
  const root = project(t, {});
  assert.equal(run(root).status, 2);
  assert.equal(run(root, { total: entry(count(0, 0)) }).status, 2);
});

test('the command line reads the summary of server/', () => {
  const done = spawnSync(process.execPath, ['--import', 'tsx', SCRIPT], { encoding: 'utf8' });
  assert.ok([0, 1, 2].includes(done.status), done.stderr);
});
