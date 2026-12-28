// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Loaded (--require) by the Stryker test runner (node-test-process.mts) in every process of a test file, the ones the
// tests start too. What the mutated code counts, it counts in globalThis.__stryker__ (Stryker's instrumenter); it goes
// to the folder of this run when the process ends.
// @ts-check
'use strict';
const { writeFileSync } = require('node:fs');
const { join } = require('node:path');
const { threadId } = require('node:worker_threads');

const folder = process.env.AXIBOARD_STRYKER_DIR;

/**
 * @typedef {{ mutantCoverage?: unknown, hitCount?: number, hitLimit?: number }} Space what Stryker's instrumenter keeps
 */

/** @param {string} to */
function keep(to) {
  // A mutant may loop for ever: the instrumented code throws past the limit, when it is given one.
  const limit = Number(process.env.AXIBOARD_STRYKER_HIT_LIMIT);
  /** @type {Space} */
  const space = limit ? { hitCount: 0, hitLimit: limit } : {};
  Reflect.set(globalThis, '__stryker__', space);
  process.on('exit', () => {
    const { mutantCoverage, hitCount = 0, hitLimit } = space;
    if (mutantCoverage) writeFileSync(join(to, `coverage-${process.pid}-${threadId}.json`), JSON.stringify(mutantCoverage));
    if (hitLimit !== undefined && hitCount > hitLimit) writeFileSync(join(to, 'hit-limit'), '');
  });
}

if (folder) keep(folder);
