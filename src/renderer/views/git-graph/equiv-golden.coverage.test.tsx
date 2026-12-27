// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The recorder of the git-graph equivalence goldens (equiv-golden.ts): how it encodes a value for a JSON file, and how a
// comparison is checked against a golden or, with the legacy files present, captured from them and saved. The files are
// stood in for, so nothing of the real goldens is read or written.
// Run: npx vitest run src/renderer/views/git-graph/equiv-golden.coverage.test.tsx
/// <reference types="node" />
import fs from 'node:fs';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { encodeForGolden, equivGolden } from './equiv-golden';
import { narrowed } from '../../../common/narrow';

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

describe('encodeForGolden', () => {
  test('values JSON cannot hold are named, and the others stay as they are', () => {
    expect(encodeForGolden(undefined)).toEqual({ $undefined: true });
    expect(encodeForGolden(() => 1)).toBe('[fn]');
    expect(encodeForGolden(Number.POSITIVE_INFINITY)).toEqual({ $number: 'Infinity' });
    expect(encodeForGolden(Number.NaN)).toEqual({ $number: 'NaN' });
    expect(encodeForGolden(10n)).toEqual({ $bigint: '10' });
    expect(encodeForGolden(Symbol('s'))).toEqual({ $symbol: 'Symbol(s)' });
    expect([encodeForGolden(null), encodeForGolden(0), encodeForGolden('text'), encodeForGolden(true)]).toEqual([null, 0, 'text', true]);
  });

  test('a node is its markup, or its name and text when it is not an element', () => {
    const el = document.createElement('p');
    el.innerHTML = '<b>x</b>';
    expect(encodeForGolden(el)).toEqual({ $node: '<p><b>x</b></p>' });
    expect(encodeForGolden(document.createTextNode('hi'))).toEqual({ $node: '#text:hi' });
    expect(encodeForGolden(document)).toEqual({ $node: '#document:' });
  });

  test('without a DOM a node-like object is an object', () => {
    vi.stubGlobal('Node', undefined);
    expect(encodeForGolden({ nodeName: 'DIV' })).toEqual({ nodeName: 'DIV' });
  });

  test('dates, errors, maps, sets, arrays and objects are told apart, and an undefined property is dropped', () => {
    expect(encodeForGolden(new Date(Date.UTC(2026, 0, 2)))).toEqual({ $date: '2026-01-02T00:00:00.000Z' });
    expect(encodeForGolden(new Date(Number.NaN))).toEqual({ $date: 'Invalid Date' });
    expect(encodeForGolden(new TypeError('bad'))).toEqual({ $error: 'TypeError', message: 'bad' });
    expect(encodeForGolden(new Map([['a', undefined]]))).toEqual({ $map: [['a', { $undefined: true }]] });
    expect(encodeForGolden(new Set([1, undefined]))).toEqual({ $set: [1, { $undefined: true }] });
    expect(encodeForGolden([1, undefined, { a: undefined, b: 2 }])).toEqual([1, { $undefined: true }, { b: 2 }]);
  });

  test('a cycle is named where it closes, and the same object twice is not a cycle', () => {
    const loop: Record<string, unknown> = { name: 'loop' };
    loop.self = loop;
    expect(encodeForGolden(loop)).toEqual({ name: 'loop', self: '[cycle]' });
    const shared = { n: 1 };
    expect(encodeForGolden([shared, shared])).toEqual([{ n: 1 }, { n: 1 }]);
  });
});

describe('equivGolden against a stored golden', () => {
  beforeEach(() => {
    vi.stubEnv('GIT_GRAPH_LEGACY_DIR', '/nowhere/legacy');
  });

  const store = (golden: Record<string, unknown[]> | null) => {
    vi.spyOn(fs, 'existsSync').mockImplementation((file) => (String(file).endsWith('.json') ? golden !== null : false));
    vi.spyOn(fs, 'readFileSync').mockImplementation(() => JSON.stringify(golden));
  };

  test('without the legacy files a comparison is checked against the golden of its test, in order', () => {
    store({ 'equivGolden against a stored golden > without the legacy files a comparison is checked against the golden of its test, in order': [{ a: 1 }, [2, 3]] });
    const recorder = equivGolden('unit', ['project-git-graph-view.js']);
    expect(recorder.capturing).toBe(false);
    expect(recorder.legacyDir).toBe('/nowhere/legacy');
    const legacy = vi.fn();
    recorder.check({ a: 1 }, legacy);
    recorder.check([2, 3], legacy);
    expect(legacy).not.toHaveBeenCalled();
    expect(() => {
      recorder.check({ a: 'other' }, legacy);
    }).toThrow();
  });

  test('a comparison that has no golden says which one is missing', () => {
    store({ 'something else': [] });
    const recorder = equivGolden('unit', ['x.js']);
    expect(() => {
      recorder.check(1, vi.fn());
    }).toThrow(/no comparison #1 for "equivGolden against a stored golden > a comparison that has no golden says which one is missing"/);
  });

  test('a golden file that is not there says how to capture it', () => {
    store(null);
    expect(() => {
      equivGolden('unit', ['x.js']).check(1, vi.fn());
    }).toThrow(/missing .*unit\.json; capture it from the legacy files/);
  });

  test('an awaited comparison and the value of the next one are read from the golden', async () => {
    store({
      'equivGolden against a stored golden > an awaited comparison and the value of the next one are read from the golden': [{ $undefined: true }, 'next'],
    });
    const recorder = equivGolden('unit', ['x.js']);
    await recorder.checkAsync(undefined, () => Promise.reject(new Error('not called')));
    expect(recorder.next(() => 'not called')).toBe('next');
  });

  test('a recorder that captured nothing writes nothing', () => {
    store({});
    const write = vi.spyOn(fs, 'writeFileSync').mockImplementation(() => undefined);
    equivGolden('unit', ['x.js']).save();
    expect(write).not.toHaveBeenCalled();
  });
});

describe('equivGolden capturing from the legacy files', () => {
  beforeEach(() => {
    vi.stubEnv('GIT_GRAPH_LEGACY_DIR', '/nowhere/legacy');
  });

  const legacyFiles = (goldenExists: boolean) => {
    vi.spyOn(fs, 'existsSync').mockImplementation((file) => (String(file).endsWith('.json') ? goldenExists : true));
    const mkdir = vi.spyOn(fs, 'mkdirSync').mockImplementation(() => undefined);
    const write = vi.spyOn(fs, 'writeFileSync').mockImplementation(() => undefined);
    return { mkdir, write };
  };

  test('each comparison is checked against the legacy output, and kept for the golden file', async () => {
    const { mkdir, write } = legacyFiles(false);
    const recorder = equivGolden('unit', ['x.js']);
    expect(recorder.capturing).toBe(true);
    recorder.check({ a: 1 }, () => ({ a: 1 }));
    await recorder.checkAsync([undefined], () => Promise.resolve([undefined]));
    expect(recorder.next(() => new Set([1]))).toEqual({ $set: [1] });
    expect(() => {
      recorder.check({ a: 1 }, () => ({ a: 2 }));
    }).toThrow();
    recorder.save();
    expect(mkdir).toHaveBeenCalledWith(expect.stringContaining('r12-equiv'), { recursive: true });
    const text = narrowed(write.mock.calls[0]?.[1], (value): value is string => typeof value === 'string', 'the text written');
    const written = JSON.parse(text) as Record<string, unknown[]>;
    const key = 'equivGolden capturing from the legacy files > each comparison is checked against the legacy output, and kept for the golden file';
    expect(written[key]).toEqual([{ a: 1 }, [{ $undefined: true }], { $set: [1] }, { a: 2 }]);
    expect(text.endsWith('\n')).toBe(true);
  });

  test('a golden file that exists is kept, unless the goldens are asked to be rewritten', () => {
    const { write } = legacyFiles(true);
    const kept = equivGolden('unit', ['x.js']);
    kept.check(1, () => 1);
    kept.save();
    expect(write).not.toHaveBeenCalled();
    vi.stubEnv('UPDATE_GOLDENS', '1');
    const rewritten = equivGolden('unit', ['x.js']);
    rewritten.check(1, () => 1);
    rewritten.save();
    expect(write).toHaveBeenCalledTimes(1);
  });

  test('a recorder that captured nothing writes nothing', () => {
    const { write } = legacyFiles(false);
    equivGolden('unit', ['x.js']).save();
    expect(write).not.toHaveBeenCalled();
  });

  test('without the folder of the legacy files named, it is looked for beside the sources', () => {
    vi.stubEnv('GIT_GRAPH_LEGACY_DIR', '');
    vi.spyOn(fs, 'existsSync').mockReturnValue(false);
    const recorder = equivGolden('unit', ['x.js']);
    expect(recorder.legacyDir.endsWith('legacy')).toBe(true);
    expect(recorder.capturing).toBe(false);
  });
});

describe('equivGolden outside a test', () => {
  test('a comparison made outside a test is looked up under that name', () => {
    vi.spyOn(fs, 'existsSync').mockReturnValue(true);
    const unnamed = { ...expect.getState() };
    delete unnamed.currentTestName;
    vi.spyOn(expect, 'getState').mockReturnValue(unnamed);
    vi.spyOn(fs, 'readFileSync').mockReturnValue(JSON.stringify({ '(outside a test)': [7] }));
    expect(equivGolden('unit', ['x.js']).capturing).toBe(true);
    vi.stubEnv('GIT_GRAPH_LEGACY_DIR', '/x');
    vi.spyOn(fs, 'existsSync').mockImplementation((file) => String(file).endsWith('.json'));
    expect(equivGolden('unit', ['x.js']).next(() => 0)).toBe(7);
  });
});
