// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// scripts/dedupe-v8-coverage.mjs: one form of each file in the raw V8 coverage, before c8 reports it.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { pathToFileURL } = require('node:url');

// eslint-disable-next-line no-unsanitized/method -- the path of this repository's own script
const load = () => import(pathToFileURL(path.join(__dirname, '..', 'scripts', 'dedupe-v8-coverage.mjs')).href);

/** A script of V8's report: `size` is the length of its code, `ran` how many of its functions were called. */
const script = (url, size, ran, idle = 0) => ({
  url,
  functions: [
    { functionName: '', ranges: [{ startOffset: 0, endOffset: size, count: ran > 0 ? 1 : 0 }] },
    ...Array.from({ length: ran }, () => ({ functionName: 'a', ranges: [{ startOffset: 1, endOffset: 2, count: 3 }] })),
    ...Array.from({ length: idle }, () => ({ functionName: 'b', ranges: [{ startOffset: 1, endOffset: 2, count: 0 }] })),
  ],
});

function folder(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dedupe-v8-'));
  t.after(() => {
    fs.rmSync(dir, { recursive: true, force: true });
  });
  return dir;
}

const write = (dir, name, report) => fs.writeFileSync(path.join(dir, name), JSON.stringify(report));
const read = (dir, name) => JSON.parse(fs.readFileSync(path.join(dir, name), 'utf8'));

test('sizeOf and weightOf: the form of a script, and how much of it ran', async () => {
  const { sizeOf, weightOf } = await load();
  assert.equal(sizeOf(script('file:///a.ts', 90, 2)), 90);
  assert.equal(sizeOf({ url: 'file:///b.ts', functions: [] }), 0, 'a script without functions has no size');
  assert.equal(weightOf(script('file:///a.ts', 90, 2, 5)), 3, 'the script itself and two functions ran; five did not');
  assert.equal(weightOf(script('file:///a.ts', 90, 0, 5)), 0);
});

test('winners: the form that ran most, then the one of most processes, then the longest', async () => {
  const { winners } = await load();
  const forms = new Map([
    [
      'by-weight',
      new Map([
        [10, { processes: 5, weight: 1 }],
        [20, { processes: 1, weight: 9 }],
      ]),
    ],
    [
      'by-processes',
      new Map([
        [10, { processes: 1, weight: 4 }],
        [20, { processes: 3, weight: 4 }],
      ]),
    ],
    [
      'by-size',
      new Map([
        [10, { processes: 2, weight: 4 }],
        [20, { processes: 2, weight: 4 }],
      ]),
    ],
    ['alone', new Map([[7, { processes: 1, weight: 0 }]])],
  ]);
  assert.deepEqual(
    [...winners(forms)],
    [
      ['by-weight', 20],
      ['by-processes', 20],
      ['by-size', 20],
      ['alone', 7],
    ],
  );
});

test('isForeign: the modules of Node and the packages of node_modules are not files of the repository', async () => {
  const { isForeign } = await load();
  assert.equal(isForeign(script('node:internal/fs/utils', 10, 1)), true);
  assert.equal(isForeign(script('file:///app/node_modules/tsx/dist/loader.mjs', 10, 1)), true);
  assert.equal(isForeign(script('file:///app/node_modules/@scope/pkg/index.js', 10, 1)), true);
  assert.equal(isForeign(script('file:///app/src/main/node_modules_of_a_name.ts', 10, 1)), false);
  assert.equal(isForeign(script('file:///app/src/main/index.ts', 10, 1)), false);
  assert.equal(isForeign(script('file:///app/out/main/index.js', 10, 1)), false, 'a bundle can map onto the sources');
  assert.equal(isForeign(script('evalmachine.<anonymous>', 10, 1)), false);
});

test('prune takes the scripts of Node and of node_modules out of every report, with their source maps, one report at a time', async (t) => {
  const { prune } = await load();
  const dir = folder(t);
  write(dir, 'coverage-1.json', {
    result: [script('node:fs', 10, 1), script('file:///app/src/a.ts', 100, 3), script('file:///app/node_modules/x/i.js', 20, 1)],
    'source-map-cache': { 'file:///app/src/a.ts': { lineLengths: [1] }, 'file:///app/node_modules/x/i.js': { lineLengths: [2] } },
  });
  write(dir, 'coverage-2.json', { result: [script('file:///app/src/a.ts', 100, 1)] });
  write(dir, 'coverage-3.json', { result: [script('node:path', 10, 1)] });
  fs.writeFileSync(path.join(dir, 'notes.txt'), 'not a report');

  assert.equal(prune(dir), 3);
  assert.deepEqual(
    read(dir, 'coverage-1.json').result.map((one) => one.url),
    ['file:///app/src/a.ts'],
  );
  assert.deepEqual(Object.keys(read(dir, 'coverage-1.json')['source-map-cache']), ['file:///app/src/a.ts']);
  assert.deepEqual(read(dir, 'coverage-3.json'), { result: [], 'source-map-cache': {} });
  assert.equal(Object.hasOwn(read(dir, 'coverage-2.json'), 'source-map-cache'), false, 'a report with nothing foreign is left as it is');
  assert.equal(prune(dir), 0, 'a second run finds nothing more');
});

test('dedupe takes the other forms of a file out of every report, with their source maps', async (t) => {
  const { dedupe } = await load();
  const dir = folder(t);
  write(dir, 'coverage-1.json', { result: [script('file:///a.ts', 100, 3), script('file:///only.ts', 50, 1)], 'source-map-cache': { 'file:///a.ts': { lineLengths: [1] }, 'file:///only.ts': { lineLengths: [2] } } });
  write(dir, 'coverage-2.json', { result: [script('file:///a.ts', 80, 1)], 'source-map-cache': { 'file:///a.ts': { lineLengths: [9] } } });
  write(dir, 'coverage-3.json', { result: [script('file:///a.ts', 100, 2)] });
  fs.writeFileSync(path.join(dir, 'notes.txt'), 'not a report');

  assert.equal(dedupe(dir), 1);
  assert.deepEqual(read(dir, 'coverage-2.json').result, [], 'the form that ran least is gone');
  assert.deepEqual(read(dir, 'coverage-2.json')['source-map-cache'], {}, 'and its source map with it');
  assert.equal(read(dir, 'coverage-1.json').result.length, 2, 'a report with nothing to take out is left as it is');
  assert.deepEqual(Object.keys(read(dir, 'coverage-1.json')['source-map-cache']), ['file:///a.ts', 'file:///only.ts']);
  assert.equal(Object.hasOwn(read(dir, 'coverage-3.json'), 'source-map-cache'), false);
  assert.equal(dedupe(dir), 0, 'a second run finds nothing more');
});

test('dedupe writes a source-map-cache for a report that had none when it takes a script out', async (t) => {
  const { dedupe } = await load();
  const dir = folder(t);
  write(dir, 'coverage-1.json', { result: [script('file:///a.ts', 100, 3)] });
  write(dir, 'coverage-2.json', { result: [script('file:///a.ts', 80, 1)] });
  assert.equal(dedupe(dir), 1);
  assert.deepEqual(read(dir, 'coverage-2.json'), { result: [], 'source-map-cache': {} });
});

test('main: says what it took out, or that there is no report', async (t) => {
  const { main, DEFAULT_DIR } = await load();
  const dir = folder(t);
  const lines = [];
  const log = (line) => lines.push(line);

  assert.equal(main([path.join(dir, 'nowhere')], { log }), 2);
  assert.match(lines.at(-1), /no V8 report in .*nowhere: run the tests under c8 first/);
  assert.equal(main([dir], { log }), 2, 'an empty folder is no report either');

  write(dir, 'coverage-1.json', { result: [script('file:///a.ts', 100, 3)] });
  write(dir, 'coverage-2.json', { result: [script('file:///a.ts', 80, 1)] });
  write(dir, 'coverage-3.json', { result: [script('node:fs', 10, 1)] });
  assert.equal(main([dir], { log }), 0);
  assert.equal(lines.at(-1), `dedupe-v8-coverage: 1 script(s) of Node and of node_modules, then 1 of another form, taken out of ${dir}`);
  assert.equal(DEFAULT_DIR, path.join('coverage', 'node', 'tmp'));
  const own = path.join(dir, DEFAULT_DIR);
  fs.mkdirSync(own, { recursive: true });
  write(own, 'coverage-1.json', { result: [script('file:///a.ts', 100, 3)] });
  assert.equal(main([], { log, cwd: dir }), 0, 'with no argument it works on the folder c8 uses');
  assert.equal(lines.at(-1), `dedupe-v8-coverage: 0 script(s) of Node and of node_modules, then 0 of another form, taken out of ${own}`);
});

test('run as a program it works on the folder it is given', (t) => {
  const dir = folder(t);
  write(dir, 'coverage-1.json', { result: [script('file:///a.ts', 100, 3)] });
  const file = path.join(__dirname, '..', 'scripts', 'dedupe-v8-coverage.mjs');

  const done = spawnSync(process.execPath, [file, dir], { encoding: 'utf8' });
  assert.equal(done.status, 0, done.stderr);
  assert.match(done.stderr, /0 script\(s\) of Node and of node_modules, then 0 of another form/);
  assert.equal(spawnSync(process.execPath, [file, path.join(dir, 'nowhere')], { encoding: 'utf8' }).status, 2);
});
