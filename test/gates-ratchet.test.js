// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// scripts/gates/ratchet.ts: the baseline ratchet the count gates share.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { collect, loadScript, put, read, tempDir } = require('../testing/gate-fixtures');

const load = () => loadScript('gates/ratchet.ts');

test('byCodePoint orders by code point, not by locale', async () => {
  const { byCodePoint } = await load();
  assert.equal(byCodePoint('a', 'a'), 0);
  assert.equal(byCodePoint('a', 'b'), -1);
  assert.equal(byCodePoint('b', 'a'), 1);
  assert.deepEqual(['b', 'a', 'B', '_', 'A'].sort(byCodePoint), ['A', 'B', '_', 'a', 'b']);
});

test('countBy counts how often each key comes', async () => {
  const { countBy } = await load();
  assert.deepEqual(countBy([]), {});
  assert.deepEqual(countBy(['x', 'y', 'x', 'x']), { x: 3, y: 1 });
  assert.deepEqual(countBy(new Set(['only'])), { only: 1 });
});

test('loadCounts reads the counts of a baseline and gives {} for a file that is not there', async (t) => {
  const { loadCounts } = await load();
  const root = tempDir(t);
  assert.deepEqual(loadCounts(path.join(root, 'none.json')), {});
  put(root, 'ok.json', JSON.stringify({ version: 1, counts: { 'a::b': 2, c: 1 } }));
  assert.deepEqual(loadCounts(path.join(root, 'ok.json')), { 'a::b': 2, c: 1 });
  put(root, 'empty.json', JSON.stringify({ version: 1, counts: {} }));
  assert.deepEqual(loadCounts(path.join(root, 'empty.json')), {});
});

test('loadCounts refuses a file that is not a baseline', async (t) => {
  const { loadCounts } = await load();
  const root = tempDir(t);
  const bad = [
    'null',
    '7',
    '"text"',
    '[]',
    '{}',
    '{"counts":null}',
    '{"counts":[]}',
    '{"counts":"x"}',
    '{"counts":{"a":0}}',
    '{"counts":{"a":-1}}',
    '{"counts":{"a":1.5}}',
    '{"counts":{"a":"2"}}',
  ];
  for (const [index, text] of bad.entries()) {
    const file = put(root, `bad-${String(index)}.json`, text);
    assert.throws(() => loadCounts(file), /is not a valid baseline/, text);
  }
  assert.throws(() => loadCounts(put(root, 'broken.json', '{')), SyntaxError);
});

test('writeCounts writes the counts by code point, two spaces, one final newline', async (t) => {
  const { writeCounts, loadCounts } = await load();
  const root = tempDir(t);
  const file = path.join(root, 'baseline.json');
  writeCounts(file, { b: 1, a: 2, B: 3 });
  assert.equal(fs.readFileSync(file, 'utf8'), '{\n  "version": 1,\n  "counts": {\n    "B": 3,\n    "a": 2,\n    "b": 1\n  }\n}\n');
  assert.deepEqual(loadCounts(file), { B: 3, a: 2, b: 1 });
});

test('compareCounts sorts the current counts into new, grown, better, and the baseline keys that are gone', async () => {
  const { compareCounts, failed } = await load();
  const baseline = { same: 2, grew: 1, shrank: 5, gone: 1, alsoGone: 3 };
  const current = { zNew: 1, same: 2, grew: 4, shrank: 2, aNew: 7 };
  const verdict = compareCounts(current, baseline);
  assert.deepEqual(verdict.added, [['aNew', 7], ['zNew', 1]]);
  assert.deepEqual(verdict.grown, [['grew', 1, 4]]);
  assert.deepEqual(verdict.improved, [['shrank', 5, 2]]);
  assert.deepEqual(verdict.fixed, ['alsoGone', 'gone']);
  assert.equal(failed(verdict), true);
});

test('failed is true for a new key or a grown count, and for nothing else', async () => {
  const { compareCounts, failed } = await load();
  assert.equal(failed(compareCounts({ a: 1 }, { a: 1 })), false);
  assert.equal(failed(compareCounts({ a: 1 }, { a: 3, gone: 1 })), false);
  assert.equal(failed(compareCounts({ a: 2 }, { a: 1 })), true);
  assert.equal(failed(compareCounts({ a: 1, b: 1 }, { a: 1 })), true);
  assert.equal(failed(compareCounts({}, {})), false);
});

test('ratchetDown lowers counts, drops keys that are gone and never adds one', async () => {
  const { ratchetDown } = await load();
  assert.deepEqual(ratchetDown({ a: 1, b: 9, fresh: 4 }, { a: 3, b: 2, gone: 5 }), { a: 1, b: 2 });
  assert.deepEqual(ratchetDown({}, { a: 1 }), {});
  assert.deepEqual(ratchetDown({ a: 1 }, {}), {});
});

test('parseFlags gives the flags, or the first argument that is not one', async () => {
  const { parseFlags } = await load();
  assert.deepEqual(parseFlags([]), { flags: { init: false, force: false, update: false } });
  assert.deepEqual(parseFlags(['--init', '--force']), { flags: { init: true, force: true, update: false } });
  assert.deepEqual(parseFlags(['--update-baseline']), { flags: { init: false, force: false, update: true } });
  assert.deepEqual(parseFlags(['--init', '--nope', '--also']), { unknown: '--nope' });
});

const GATE = (root) => ({ label: 'demo', baseline: path.join(root, 'baseline.json'), hint: 'Run the demo.' });
const NO_FLAGS = { init: false, force: false, update: false };

test('runRatchet --init writes today\'s counts, and needs --force to replace a baseline', async (t) => {
  const { runRatchet } = await load();
  const root = tempDir(t);
  const gate = GATE(root);
  const first = collect();
  assert.equal(runRatchet(gate, { b: 2, a: 1 }, { ...NO_FLAGS, init: true }, first.io), 0);
  assert.deepEqual(first.out, ['demo: wrote the baseline with 3 tolerated finding(s)']);
  assert.deepEqual(JSON.parse(read(root, 'baseline.json')).counts, { a: 1, b: 2 });

  const refused = collect();
  assert.equal(runRatchet(gate, { c: 1 }, { ...NO_FLAGS, init: true }, refused.io), 2);
  assert.deepEqual(refused.err, [`demo: ${gate.baseline} exists: use --force to overwrite`]);
  assert.deepEqual(JSON.parse(read(root, 'baseline.json')).counts, { a: 1, b: 2 });

  const forced = collect();
  assert.equal(runRatchet(gate, { c: 1 }, { init: true, force: true, update: false }, forced.io), 0);
  assert.deepEqual(JSON.parse(read(root, 'baseline.json')).counts, { c: 1 });
});

test('runRatchet checks against the baseline: ok, with what is better or fixed', async (t) => {
  const { runRatchet } = await load();
  const root = tempDir(t);
  const gate = GATE(root);
  put(root, 'baseline.json', JSON.stringify({ version: 1, counts: { a: 3, b: 1, gone: 2 } }));
  const run = collect();
  assert.equal(runRatchet(gate, { a: 1, b: 1 }, NO_FLAGS, run.io), 0);
  assert.deepEqual(run.err, []);
  assert.deepEqual(run.out, [
    'better: a 3 -> 1 (run --update-baseline to lock it in)',
    'fixed: gone (run --update-baseline to drop it)',
    'demo ok (2 tolerated finding(s) in the baseline)',
  ]);
});

test('runRatchet checks against the baseline: a new key or a grown count fails', async (t) => {
  const { runRatchet } = await load();
  const root = tempDir(t);
  const gate = GATE(root);
  put(root, 'baseline.json', JSON.stringify({ version: 1, counts: { a: 1 } }));
  const run = collect();
  assert.equal(runRatchet(gate, { a: 2, fresh: 1 }, NO_FLAGS, run.io), 1);
  assert.deepEqual(run.out, []);
  assert.deepEqual(run.err, ['NEW   fresh (1)', 'GREW  a 1 -> 2', 'demo FAILED: new or grown findings (see above). Run the demo.']);
});

test('runRatchet checks with no baseline file as an empty baseline', async (t) => {
  const { runRatchet } = await load();
  const root = tempDir(t);
  const clean = collect();
  assert.equal(runRatchet(GATE(root), {}, NO_FLAGS, clean.io), 0);
  assert.deepEqual(clean.out, ['demo ok (0 tolerated finding(s) in the baseline)']);
  const dirty = collect();
  assert.equal(runRatchet(GATE(root), { a: 1 }, NO_FLAGS, dirty.io), 1);
});

test('runRatchet --update-baseline lowers the baseline and drops what is gone, and adds nothing', async (t) => {
  const { runRatchet } = await load();
  const root = tempDir(t);
  const gate = GATE(root);
  put(root, 'baseline.json', JSON.stringify({ version: 1, counts: { a: 3, b: 1, gone: 2 } }));
  const run = collect();
  assert.equal(runRatchet(gate, { a: 1, b: 1 }, { ...NO_FLAGS, update: true }, run.io), 0);
  assert.deepEqual(run.out, ['demo: baseline updated']);
  assert.deepEqual(JSON.parse(read(root, 'baseline.json')).counts, { a: 1, b: 1 });
});

test('runRatchet --update-baseline refuses while there is a new or grown finding, and writes nothing', async (t) => {
  const { runRatchet } = await load();
  const root = tempDir(t);
  const gate = GATE(root);
  const before = JSON.stringify({ version: 1, counts: { a: 1 } });
  put(root, 'baseline.json', before);
  const run = collect();
  assert.equal(runRatchet(gate, { a: 2 }, { ...NO_FLAGS, update: true }, run.io), 1);
  assert.deepEqual(run.err, ['GREW  a 1 -> 2', 'demo: refusing to update: fix the new or grown findings first']);
  assert.equal(read(root, 'baseline.json'), before);
});

test('runRatchet reports to the process streams when it is given no io', async (t) => {
  const { runRatchet, STDIO } = await load();
  const root = tempDir(t);
  const stdout = t.mock.method(process.stdout, 'write', () => true);
  const stderr = t.mock.method(process.stderr, 'write', () => true);
  const code = runRatchet(GATE(root), { a: 1 }, NO_FLAGS);
  const errors = [...stderr.mock.calls];
  const outputs = [...stdout.mock.calls];
  stdout.mock.restore();
  stderr.mock.restore();
  assert.equal(code, 1);
  assert.deepEqual(errors.map((call) => call.arguments[0]), ['NEW   a (1)\n', 'demo FAILED: new or grown findings (see above). Run the demo.\n']);
  assert.deepEqual(outputs, []);
  assert.equal(typeof STDIO.out, 'function');
  assert.equal(typeof STDIO.err, 'function');
});

test('STDIO.out writes a line to stdout', async (t) => {
  const { STDIO } = await load();
  const stdout = t.mock.method(process.stdout, 'write', () => true);
  STDIO.out('hello');
  const calls = [...stdout.mock.calls];
  stdout.mock.restore();
  assert.deepEqual(calls.map((call) => call.arguments[0]), ['hello\n']);
});
