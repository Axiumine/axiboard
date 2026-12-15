// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// scripts/merge-lcov.mjs: the lcov reports of the two suites, merged for Qodana.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { pathToFileURL } = require('node:url');

// eslint-disable-next-line no-unsanitized/method -- the path of this repository's own script
const load = () => import(pathToFileURL(path.join(__dirname, '..', 'scripts', 'merge-lcov.mjs')).href);

const NODE = ['TN:', 'SF:src/a.ts', 'FN:1,f', 'FNDA:2,f', 'FNF:1', 'FNH:1', 'BRDA:3,0,0,1', 'BRDA:3,0,1,-', 'BRF:2', 'BRH:1', 'DA:1,2', 'DA:3,0', 'LF:2', 'LH:1', 'end_of_record', ''].join('\n');
const VITEST = ['TN:', 'SF:/repo/src/a.ts', 'FN:1,f', 'FNDA:0,f', 'BRDA:3,0,1,4', 'DA:3,5', 'DA:9,1', 'end_of_record', 'TN:', 'SF:/repo/src/b.ts', 'DA:2,0', 'end_of_record', ''].join('\n');

function folder(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'merge-lcov-'));
  t.after(() => {
    fs.rmSync(dir, { recursive: true, force: true });
  });
  return dir;
}

test('parseLcov and normalize: absolute paths become relative with forward slashes', async () => {
  const { parseLcov, normalize } = await load();
  assert.equal(normalize('/repo/src/a.ts', '/repo'), 'src/a.ts');
  assert.equal(normalize('src/a.ts', '/repo'), 'src/a.ts');

  const files = parseLcov(`${NODE}\n${VITEST}`, '/repo');
  assert.deepEqual([...files.keys()], ['src/a.ts', 'src/b.ts']);
  const a = files.get('src/a.ts');
  assert.equal(a.da.get('3'), 5, 'hits add up');
  assert.equal(a.da.get('9'), 1);
  assert.equal(a.fnda.get('f'), 2);
  assert.equal(a.brda.get('3,0,1'), 4, 'a branch one report reached is reached');
  assert.equal(a.brda.get('3,0,0'), 1);
});

test('formatLcov writes totals that count what was hit, in a fixed order', async () => {
  const { parseLcov, formatLcov } = await load();
  const text = formatLcov(parseLcov(`${NODE}\n${VITEST}`, '/repo'));
  assert.equal(
    text,
    [
      'TN:', 'SF:src/a.ts', 'FN:1,f', 'FNDA:2,f', 'FNF:1', 'FNH:1',
      'BRDA:3,0,0,1', 'BRDA:3,0,1,4', 'BRF:2', 'BRH:2',
      'DA:1,2', 'DA:3,5', 'DA:9,1', 'LF:3', 'LH:3', 'end_of_record',
      'TN:', 'SF:src/b.ts', 'FNF:0', 'FNH:0', 'BRF:0', 'BRH:0', 'DA:2,0', 'LF:1', 'LH:0', 'end_of_record', '',
    ].join('\n'),
  );

  const unreached = formatLcov(parseLcov('SF:x.ts\nBRDA:1,0,0,-\nBRDA:1,0,0,-\nFN:1,g\nend_of_record\nlost line\n', '/repo'));
  assert.match(unreached, /BRDA:1,0,0,-\nBRF:1\nBRH:0/);
  assert.match(unreached, /FNDA:0,g/, 'a function with no FNDA line was never called');
  assert.equal(formatLcov(parseLcov('DA:1,1\n', '/repo')), '\n', 'a record outside SF and end_of_record is ignored');

  const ordered = formatLcov(parseLcov('SF:z.ts\nBRDA:10,0,0,1\nBRDA:2,0,1,1\nBRDA:2,0,0,1\nend_of_record\n', '/repo'));
  assert.match(ordered, /BRDA:2,0,0,1\nBRDA:2,0,1,1\nBRDA:10,0,0,1\nBRF:3/, 'branches by their numbers, not as text');

  const reached = parseLcov('SF:y.ts\nBRDA:5,0,0,2\nend_of_record\n', '/repo');
  parseLcov('SF:y.ts\nBRDA:5,0,0,-\nend_of_record\n', '/repo', reached);
  assert.equal(reached.get('y.ts').brda.get('5,0,0'), 2, 'a report that did not reach a branch takes nothing from it');
});

test('mergeReports skips a report that is missing and writes none when all are', async (t) => {
  const { mergeReports } = await load();
  const root = folder(t);
  fs.mkdirSync(path.join(root, 'a'));
  fs.writeFileSync(path.join(root, 'a', 'lcov.info'), NODE);

  assert.equal(mergeReports({ root, reports: ['b/lcov.info'], output: 'out/lcov.info' }), 0);
  assert.equal(fs.existsSync(path.join(root, 'out')), false);
  assert.equal(mergeReports({ root, reports: ['a/lcov.info', 'b/lcov.info'], output: 'out/lcov.info' }), 1);
  assert.match(fs.readFileSync(path.join(root, 'out', 'lcov.info'), 'utf8'), /^TN:\nSF:src\/a\.ts\n/);
});

test('main: merges the default reports, or says which are missing', async (t) => {
  const { main, REPORTS, OUTPUT } = await load();
  const root = folder(t);
  const lines = [];
  const log = (line) => lines.push(line);

  assert.equal(main([], { root, log }), 2);
  assert.match(lines.at(-1), /^merge-lcov: none of coverage\/node\/lcov\.info, coverage\/vitest\/lcov\.info exists/);

  for (const [index, report] of REPORTS.entries()) {
    fs.mkdirSync(path.dirname(path.join(root, report)), { recursive: true });
    fs.writeFileSync(path.join(root, report), index === 0 ? NODE : VITEST.replaceAll('/repo/', `${root}/`));
  }
  assert.equal(main([], { root, log }), 0);
  assert.equal(lines.at(-1), `merge-lcov: 2 reports merged into ${OUTPUT}`);
  assert.match(fs.readFileSync(path.join(root, OUTPUT), 'utf8'), /SF:src\/b\.ts/);

  assert.equal(main([REPORTS[0]], { root, log }), 0);
  assert.equal(lines.at(-1), `merge-lcov: 1 report merged into ${OUTPUT}`);
});

test('run as a program it merges the reports of the folder it is run in', async (t) => {
  const root = folder(t);
  fs.mkdirSync(path.join(root, 'coverage', 'node'), { recursive: true });
  fs.writeFileSync(path.join(root, 'coverage', 'node', 'lcov.info'), NODE);
  const script = path.join(__dirname, '..', 'scripts', 'merge-lcov.mjs');

  const done = spawnSync(process.execPath, [script], { cwd: root, encoding: 'utf8' });
  assert.equal(done.status, 0, done.stderr);
  assert.ok(fs.existsSync(path.join(root, 'coverage', 'lcov.info')));
  assert.equal(spawnSync(process.execPath, [script], { cwd: folder(t), encoding: 'utf8' }).status, 2);
});
