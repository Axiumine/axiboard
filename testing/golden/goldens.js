// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// goldens.js — golden files: the legacy view's output, written once, which
// the React rewrite must then match.
'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

/** The file of one line of a stack, `... (file:line:column)` or `at file:line:column`; undefined for another line. */
function fileOfFrame(/** @type {string} */ line) {
  // The end alone, then the first bracket before it: one expression for both would search every bracket to the end.
  const end = /:\d+:\d+\)$/.exec(line);
  const open = line.indexOf('(');
  if (end && open >= 0) return line.slice(open + 1, end.index);
  return /at (.*):\d+:\d+$/.exec(line)?.[1];
}

/** The test file that called in here: the first stack frame outside this folder. */
function callerFile() {
  const lines = String(new Error().stack).split('\n').slice(1);
  for (const line of lines) {
    const file = fileOfFrame(line)?.replace(/^file:\/\//, '');
    if (file && path.isAbsolute(file) && !file.startsWith(__dirname + path.sep)) return file;
  }
  throw new Error('golden: cannot tell the calling test file; pass {dir}');
}

function goldenPath(/** @type {string} */ name, /** @type {{dir?: string}} */ opts) {
  const dir = opts.dir || path.join(path.dirname(callerFile()), '__goldens__');
  return path.join(dir, `${name}.json`);
}

// Every `html` string, and every `…Html` one (at any depth), is kept as an
// array of lines, for readable diffs.
const isHtmlKey = (/** @type {string} */ key) => key === 'html' || /Html$/.test(key);
/** @returns {value is unknown[]} */
const isArray = (/** @type {unknown} */ value) => Array.isArray(value);
/** @returns {value is Record<string, unknown>} */
const isObject = (/** @type {unknown} */ value) => !!value && typeof value === 'object';
/** @returns {unknown} */
function mapHtml(/** @type {unknown} */ value, /** @type {(html: unknown) => unknown} */ fn) {
  if (isArray(value)) return value.map((v) => mapHtml(v, fn));
  if (!isObject(value)) return value;
  /** @type {Record<string, unknown>} */
  const out = {};
  for (const [key, v] of Object.entries(value)) out[key] = isHtmlKey(key) ? fn(v) : mapHtml(v, fn);
  return out;
}
function toFile(/** @type {unknown} */ value) {
  return (
    JSON.stringify(
      mapHtml(value, (v) => (typeof v === 'string' ? v.split('\n') : v)),
      null,
      2,
    ) + '\n'
  );
}
function fromFile(/** @type {string} */ text) {
  return mapHtml(JSON.parse(text), (v) => (isArray(v) && v.every((l) => typeof l === 'string') ? v.join('\n') : v));
}
/** The value as it reads back from a file (JSON round trip). */
function plain(/** @type {unknown} */ value) {
  return fromFile(toFile(value));
}

function compare(/** @type {string} */ file, /** @type {unknown} */ value, /** @type {string} */ name) {
  // GOLDEN_ACTUAL_DIR=<dir>: also writes what was compared there, to diff it with the golden.
  if (process.env.GOLDEN_ACTUAL_DIR) {
    fs.mkdirSync(process.env.GOLDEN_ACTUAL_DIR, { recursive: true });
    fs.writeFileSync(path.join(process.env.GOLDEN_ACTUAL_DIR, path.basename(file)), toFile(value));
  }
  const expected = fromFile(fs.readFileSync(file, 'utf8'));
  const actual = plain(value);
  // The html first, compared as text, so a failure shows a line diff.
  /** @returns {[string, string][]} */
  const htmlOf = (/** @type {unknown} */ v, /** @type {string} */ at = '') => {
    if (!isObject(v)) return [];
    return Object.entries(v).flatMap(([k, x]) => /** @type {[string, string][]} */ (isHtmlKey(k) && typeof x === 'string' ? [[at + k, x]] : htmlOf(x, `${at}${k}.`)));
  };
  const want = new Map(htmlOf(expected));
  for (const [at, html] of htmlOf(actual)) {
    if (want.has(at)) assert.equal(html, want.get(at), `golden ${name}: ${at} differs (${file})`);
  }
  assert.deepEqual(actual, expected, `golden ${name}: differs from ${file}`);
}

/**
 * Compares `value` (usually {html, calls}) with the golden `name`; writes it
 * when the file is missing or UPDATE_GOLDENS=1. Use it on the legacy view.
 * Files: `<dir>/<name>.json`, dir defaulting to `__goldens__/` beside the test file.
 * @param {string} name
 * @param {unknown} value
 * @param {{dir?: string}} [opts]
 * @returns {{written: boolean, file: string}}
 */
function expectGolden(name, value, opts = {}) {
  const file = goldenPath(name, opts);
  if (process.env.UPDATE_GOLDENS === '1' || !fs.existsSync(file)) {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, toFile(value));
    return { written: true, file };
  }
  compare(file, value, name);
  return { written: false, file };
}

/**
 * Compares `value` with the golden `name` and never writes it: a missing
 * golden fails. Use it on the React component, so UPDATE_GOLDENS=1 cannot
 * turn the React output into the reference.
 * @param {string} name
 * @param {unknown} value
 * @param {{dir?: string}} [opts]
 */
function matchGolden(name, value, opts = {}) {
  const file = goldenPath(name, opts);
  if (!fs.existsSync(file)) throw new Error(`golden ${name}: missing ${file}; capture it from the legacy view first (expectGolden)`);
  compare(file, value, name);
  return { file };
}

module.exports = { expectGolden, matchGolden };
