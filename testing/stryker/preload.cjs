// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Loaded (--require) by the Stryker test runner (node-test-process.mts) in every process of a test file, the ones the
// tests start too. What the mutated code counts, it counts in globalThis.__stryker__ (Stryker's instrumenter); it goes
// to the folder of this run when the process ends. A vm context is a world of its own, where the mutated code would find
// neither the counters nor the mutant to switch on: every new one is given the same.
'use strict';
const { writeFileSync } = require('node:fs');
const { join } = require('node:path');
const vm = require('node:vm');
const { threadId } = require('node:worker_threads');

const folder = process.env.AXIBOARD_STRYKER_DIR;

/**
 * @typedef {{ activeMutant?: string | undefined, mutantCoverage?: unknown, hitCount?: number, hitLimit?: number }} Space
 * what Stryker's instrumenter keeps
 */

/** @param {Space} space */
function shareWithContexts(space) {
  const create = vm.createContext;
  /** @param {unknown[]} args */
  const sharing = (...args) => {
    const [sandbox = {}, ...rest] = args;
    if (typeof sandbox === 'object' && sandbox !== null && Object.isExtensible(sandbox) && !Reflect.has(sandbox, '__stryker__')) {
      // Not enumerable: a test that lists the globals of a page does not meet it.
      Reflect.defineProperty(sandbox, '__stryker__', { value: space, writable: true, configurable: true });
    }
    return Reflect.apply(create, vm, [sandbox, ...rest]);
  };
  Reflect.set(vm, 'createContext', sharing);
}

/** @param {string} to */
function keep(to) {
  // A mutant may loop for ever: the instrumented code throws past the limit, when it is given one.
  const limit = Number(process.env.AXIBOARD_STRYKER_HIT_LIMIT);
  /** @type {Space} */
  const space = limit ? { hitCount: 0, hitLimit: limit } : {};
  space.activeMutant = process.env.__STRYKER_ACTIVE_MUTANT__;
  Reflect.set(globalThis, '__stryker__', space);
  shareWithContexts(space);
  process.on('exit', () => {
    const { mutantCoverage, hitCount = 0, hitLimit } = space;
    if (mutantCoverage) writeFileSync(join(to, `coverage-${process.pid}-${threadId}.json`), JSON.stringify(mutantCoverage));
    if (hitLimit !== undefined && hitCount > hitLimit) writeFileSync(join(to, 'hit-limit'), '');
  });
}

if (folder) keep(folder);
