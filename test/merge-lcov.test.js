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

const NODE = ['TN:', 'SF:src/a.ts', 'FN:2,f', 'FNDA:2,f', 'FNF:1', 'FNH:1', 'BRDA:3,0,0,1', 'BRDA:3,0,1,-', 'BRF:2', 'BRH:1', 'DA:2,2', 'DA:3,0', 'LF:2', 'LH:1', 'end_of_record', ''].join('\n');
const VITEST = ['TN:', 'SF:/repo/src/a.ts', 'FN:2,f', 'FNDA:0,f', 'BRDA:3,0,1,4', 'DA:3,5', 'DA:9,1', 'end_of_record', 'TN:', 'SF:/repo/src/b.ts', 'DA:2,0', 'end_of_record', ''].join('\n');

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
  assert.equal(a.da.has('2'), false, 'a line only the earlier report lists is no line of the source');
  assert.equal(a.fnda.get('f'), 2);
  assert.equal(a.brda.get('3,0,1'), 4, 'a branch one report reached is reached');
  assert.equal(a.brda.has('3,0,0'), false, 'a branch only the earlier report lists is dropped');
});

test('formatLcov writes totals that count what was hit, in a fixed order', async () => {
  const { parseLcov, formatLcov } = await load();
  const text = formatLcov(parseLcov(`${NODE}\n${VITEST}`, '/repo'));
  assert.equal(text, ['TN:', 'SF:src/a.ts', 'FN:2,f', 'FNDA:2,f', 'FNF:1', 'FNH:1', 'BRDA:3,0,1,4', 'BRF:1', 'BRH:1', 'DA:3,5', 'DA:9,1', 'LF:2', 'LH:2', 'end_of_record', 'TN:', 'SF:src/b.ts', 'FNF:0', 'FNH:0', 'BRF:0', 'BRH:0', 'DA:2,0', 'LF:1', 'LH:0', 'end_of_record', ''].join('\n'));

  const unreached = formatLcov(parseLcov('SF:x.ts\nBRDA:2,0,0,-\nBRDA:2,0,0,-\nFN:2,g\nend_of_record\nlost line\n', '/repo'));
  assert.match(unreached, /BRDA:2,0,0,-\nBRF:1\nBRH:0/);
  assert.match(unreached, /FNDA:0,g/, 'a function with no FNDA line was never called');
  assert.equal(formatLcov(parseLcov('DA:2,1\n', '/repo')), '\n', 'a record outside SF and end_of_record is ignored');

  const ordered = formatLcov(parseLcov('SF:z.ts\nBRDA:10,0,0,1\nBRDA:2,0,1,1\nBRDA:2,0,0,1\nend_of_record\n', '/repo'));
  assert.match(ordered, /BRDA:2,0,0,1\nBRDA:2,0,1,1\nBRDA:10,0,0,1\nBRF:3/, 'branches by their numbers, not as text');

  const reached = parseLcov('SF:y.ts\nBRDA:5,0,0,2\nend_of_record\n', '/repo');
  parseLcov('SF:y.ts\nBRDA:5,0,0,-\nend_of_record\n', '/repo', reached);
  assert.equal(reached.get('y.ts').brda.get('5,0,0'), 2, 'a report that did not reach a branch takes nothing from it');
});

test('a file no test loaded (c8 "all") gives way to a report that has data, in either order', async () => {
  const { parseLcov } = await load();
  const unloaded = 'SF:src/c.ts\nFN:1,(empty-report)\nFNDA:0,(empty-report)\nDA:2,0\nDA:3,0\nDA:4,0\nend_of_record\n';
  const loaded = 'SF:src/c.ts\nFN:3,g\nFNDA:3,g\nDA:3,3\nend_of_record\n';
  const lines = (...reports) => [...parseLcov(reports.join(''), '/repo').get('src/c.ts').da.keys()];

  assert.deepEqual(lines(unloaded, loaded), ['3']);
  assert.deepEqual(lines(loaded, unloaded), ['3']);
  assert.deepEqual(lines(unloaded, unloaded), ['2', '3', '4'], 'no report has data: the file stays unhit');
  assert.deepEqual(lines('SF:src/c.ts\nDA:7,1\n'), ['7'], 'a report cut before end_of_record keeps its last file');
});

test('line 1 is the licence header: what a report lists there is no code', async () => {
  const { parseLcov } = await load();
  const wrapper = 'SF:src/e.ts\nFN:1,get\nFN:3,real\nFNDA:0,get\nFNDA:4,real\nBRDA:1,0,0,0\nBRDA:3,0,0,2\nDA:1,0\nDA:3,4\nend_of_record\n';
  const e = parseLcov(wrapper, '/repo').get('src/e.ts');

  assert.deepEqual([...e.da], [['3', 4]]);
  assert.deepEqual([...e.fn], [['real', '3']]);
  assert.deepEqual([...e.fnda], [['real', 4]], 'a call count of a function that is not kept is not kept either');
  assert.deepEqual([...e.brda], [['3,0,0', 2]]);
});

test('the later report decides which items a file has, the earlier one adds its hits to them', async () => {
  const { parseLcov } = await load();
  const node = 'SF:src/d.tsx\nFN:2,wrap\nFN:4,run\nFNDA:0,wrap\nFNDA:2,run\nBRDA:4,0,0,1\nDA:2,0\nDA:3,0\nDA:4,3\nend_of_record\n';
  const vitest = 'SF:src/d.tsx\nFN:4,run\nFN:8,idle\nFNDA:5,run\nBRDA:4,0,0,0\nDA:4,5\nDA:5,0\nend_of_record\n';
  const d = parseLcov(`${node}${vitest}`, '/repo').get('src/d.tsx');

  assert.deepEqual(
    [...d.da],
    [
      ['4', 8],
      ['5', 0],
    ],
    'the wrapper line of the first report is gone, a shared line adds',
  );
  assert.deepEqual(
    [...d.fn],
    [
      ['run', '4'],
      ['idle', '8'],
    ],
  );
  assert.deepEqual(
    [...d.fnda],
    [
      ['run', 7],
      ['idle', 0],
    ],
    'a function the later report never saw called has no hit',
  );
  assert.deepEqual([...d.brda], [['4,0,0', 1]]);

  const typesOnly = parseLcov(`${node}SF:src/d.tsx\nend_of_record\n`, '/repo').get('src/d.tsx');
  assert.equal(typesOnly.da.size, 0, 'a source with no executable line has none, whatever the first report lists');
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
  assert.match(lines.at(-1), /^merge-lcov: none of coverage\/node\/lcov\.info, coverage\/vitest\/lcov\.info, server\/coverage\/lcov\.info exists/);

  for (const [index, report] of REPORTS.entries()) {
    fs.mkdirSync(path.dirname(path.join(root, report)), { recursive: true });
    fs.writeFileSync(path.join(root, report), index === 0 ? NODE : VITEST.replaceAll('/repo/', `${root}/`));
  }
  assert.equal(main([], { root, log }), 0);
  assert.equal(lines.at(-1), `merge-lcov: 3 reports merged into ${OUTPUT}`);
  assert.match(fs.readFileSync(path.join(root, OUTPUT), 'utf8'), /SF:src\/b\.ts/);

  assert.equal(main([REPORTS[0]], { root, log }), 0);
  assert.equal(lines.at(-1), `merge-lcov: 1 report merged into ${OUTPUT}`);
});

test("server/'s report writes its paths from server/", async (t) => {
  const { mergeReports, REPORTS } = await load();
  const root = folder(t);
  fs.mkdirSync(path.dirname(path.join(root, REPORTS[2])), { recursive: true });
  fs.writeFileSync(path.join(root, REPORTS[2]), 'TN:\nSF:src/link/a.ts\nDA:3,1\nend_of_record\n');

  assert.equal(mergeReports({ root, reports: [REPORTS[2]], output: 'out/lcov.info' }), 1);
  assert.match(fs.readFileSync(path.join(root, 'out', 'lcov.info'), 'utf8'), /^TN:\nSF:server\/src\/link\/a\.ts\n/);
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
