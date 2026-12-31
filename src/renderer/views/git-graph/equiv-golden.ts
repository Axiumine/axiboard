// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The git-graph equivalence tests (render.equiv, state-data.equiv) compared the
// TS modules with the legacy files live. The legacy files are gone (R12a), so
// their outputs on the tests' inputs are goldens in testing/golden/r12-equiv/,
// one file per test file: { [test name]: [output of each comparison, in order] }.
//
// Capture (one-off, with the legacy project-git-graph-view.js and
// git-graph-render.js in <dir>):
//   GIT_GRAPH_LEGACY_DIR=<dir> npx vitest run src/renderer/views/git-graph/*.equiv.test.tsx
// It writes a golden file only when it is missing or UPDATE_GOLDENS=1. Without
// the legacy files, each comparison checks the TS output against the golden.
//
// Values are encoded so a JSON file holds what toEqual compared: undefined in
// arrays, Map, Set, DOM nodes (their outerHTML), Dates, errors, non-finite
// numbers. An object property that is undefined is dropped, as toEqual ignores it.
/// <reference types="node" />
import fs from 'node:fs';
import path from 'node:path';
import { expect } from 'vitest';
import { fieldsIn, isList } from '../../../common/unknown-values';

const GOLDEN_DIR = path.join(import.meta.dirname, '../../../../testing/golden/r12-equiv');

// What `instanceof` proves, with what they hold left unknown.
const isMap = (value: object): value is Map<unknown, unknown> => value instanceof Map;
const isSet = (value: object): value is Set<unknown> => value instanceof Set;

/** What is not an object: as JSON holds it, or named where JSON cannot. */
function encodedScalar(value: unknown): unknown {
  if (value === undefined) return { $undefined: true };
  if (typeof value === 'function') return '[fn]';
  if (typeof value === 'number' && !Number.isFinite(value)) return { $number: String(value) };
  if (typeof value === 'bigint') return { $bigint: String(value) };
  if (typeof value === 'symbol') return { $symbol: String(value) };
  return value;
}

/** A DOM node, a Date or an Error, by what it holds; undefined for any other object. */
function encodedInstance(value: object): object | undefined {
  if (typeof Node !== 'undefined' && value instanceof Node) {
    return { $node: value instanceof Element ? value.outerHTML : `${value.nodeName}:${value.textContent ?? ''}` };
  }
  if (value instanceof Date) return { $date: Number.isNaN(value.getTime()) ? 'Invalid Date' : value.toISOString() };
  if (value instanceof Error) return { $error: value.name, message: value.message };
  return undefined;
}

/** A Map, a Set, a list or an object, with each thing it holds encoded. */
function encodedContents(value: object, seen: WeakSet<object>): unknown {
  if (isMap(value)) return { $map: [...value].map(([k, v]) => [encodeForGolden(k, seen), encodeForGolden(v, seen)]) };
  if (isSet(value)) return { $set: [...value].map((v) => encodeForGolden(v, seen)) };
  if (isList(value)) return Array.from(value, (v) => encodeForGolden(v, seen));
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(fieldsIn(value))) if (v !== undefined) out[k] = encodeForGolden(v, seen);
  return out;
}

export function encodeForGolden(value: unknown, seen: WeakSet<object> = new WeakSet()): unknown {
  if (!value || typeof value !== 'object') return encodedScalar(value);
  const instance = encodedInstance(value);
  if (instance) return instance;
  if (seen.has(value)) return '[cycle]';
  seen.add(value);
  try {
    return encodedContents(value, seen);
  } finally {
    seen.delete(value);
  }
}

export interface EquivGolden {
  /** The legacy files are there: capture (and compare live). */
  readonly capturing: boolean;
  /** The folder the legacy files are read from. */
  readonly legacyDir: string;
  /**
   * One comparison: `actual` is the TS output; `legacy` gives the legacy one
   * (called only when capturing). Checks the TS output against the golden, or
   * against the live legacy output while capturing.
   */
  check(actual: unknown, legacy: () => unknown): void;
  /** Same as check for a legacy output that is awaited. */
  checkAsync(actual: unknown, legacy: () => Promise<unknown>): Promise<void>;
  /** The golden (or live legacy) value of the next comparison, without comparing (for checks the test does itself). */
  next(legacy: () => unknown): unknown;
  /** Write the captured goldens (afterAll). */
  save(): void;
}

/** Which comparison of the running test comes next: the test's name and a count per test. */
function slotCounter(): () => { key: string; index: number } {
  const counters = new Map<string, number>();
  return () => {
    const key = expect.getState().currentTestName || '(outside a test)';
    const index = counters.get(key) ?? 0;
    counters.set(key, index + 1);
    return { key, index };
  };
}

function readGoldens(name: string, file: string): Record<string, unknown[]> {
  if (!fs.existsSync(file)) throw new Error(`golden ${name}: missing ${file}; capture it from the legacy files (see equiv-golden.ts)`);
  return JSON.parse(fs.readFileSync(file, 'utf8')) as Record<string, unknown[]>;
}

/** The outputs captured so far, by test name; a test with none yet has no list. */
type Captured = Partial<Record<string, unknown[]>>;

/** Keeps what comparison `index` of the test `key` captured. */
function keepCapture(captured: Captured, { key, index }: { key: string; index: number }, value: unknown): void {
  const list = captured[key] ?? [];
  captured[key] = list;
  list[index] = value;
}

/** What was captured, written when there is no golden yet or UPDATE_GOLDENS says to. */
function writeGoldens(file: string, captured: Captured): void {
  if (!Object.keys(captured).length) return;
  if (fs.existsSync(file) && process.env.UPDATE_GOLDENS !== '1') return;
  fs.mkdirSync(GOLDEN_DIR, { recursive: true });
  fs.writeFileSync(file, `${JSON.stringify(captured, null, 2)}\n`);
}

/** The recorder of one equivalence test file; `files` are the legacy files it needs. */
export function equivGolden(name: string, files: string[]): EquivGolden {
  const legacyDir = process.env.GIT_GRAPH_LEGACY_DIR || path.join(import.meta.dirname, '../../legacy');
  const capturing = files.every((file) => fs.existsSync(path.join(legacyDir, file)));
  const file = path.join(GOLDEN_DIR, `${name}.json`);
  const captured: Captured = {};
  let stored: Record<string, unknown[]> | null = null;
  const slot = slotCounter();
  const goldenAt = (key: string, index: number): unknown => {
    stored ||= readGoldens(name, file);
    const list = stored[key];
    if (!list || index >= list.length) throw new Error(`golden ${name}: no comparison #${index + 1} for "${key}" in ${file}`);
    return list[index];
  };
  const take = (legacyValue: () => unknown): unknown => {
    const { key, index } = slot();
    if (!capturing) return goldenAt(key, index);
    const encoded = encodeForGolden(legacyValue());
    keepCapture(captured, { key, index }, encoded);
    return encoded;
  };

  return {
    capturing,
    legacyDir,
    check(actual, legacy) {
      const want = take(legacy);
      expect(encodeForGolden(actual)).toEqual(want);
    },
    async checkAsync(actual, legacy) {
      const { key, index } = slot();
      let want: unknown;
      if (capturing) {
        want = encodeForGolden(await legacy());
        keepCapture(captured, { key, index }, want);
      } else {
        want = goldenAt(key, index);
      }
      expect(encodeForGolden(actual)).toEqual(want);
    },
    next(legacy) {
      return take(legacy);
    },
    save() {
      if (capturing) writeGoldens(file, captured);
    },
  };
}
