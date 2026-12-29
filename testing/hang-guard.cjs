// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
'use strict';
// A test file whose tests are all done ends. One that keeps a server, a timer or a child process open waits for ever:
// `--test-timeout` limits a test, not a file, so the run hung until the limit of the job of CI, and its log did not say on
// which file. Loaded (--require) in the process of every test file: node:test runs a root `after` hook once the tests it
// knows are all done, and only then does the clock start. No test is cut off to get there. server/'s suite loads it
// too (server/package.json, "test").
//
//   AXIBOARD_TEST_GRACE_MS             how long a file may take to end after its last test (30 s)
//   AXIBOARD_TEST_LEFT_OPEN=expected   the file leaves things open on purpose: it ends with what its tests gave, silently
//                                     (the scenarios of testing/main-process, which start the app and never quit it)
const { isMainThread } = require('node:worker_threads');

const GRACE_MS = 30_000;

function guard() {
  const { after, beforeEach, afterEach } = require('node:test');
  const { writeSync } = require('node:fs');
  // Kept as they are now: a test may put fakes in their place.
  const { setTimeout: later, clearTimeout: cancel } = globalThis;
  const exit = process.exit.bind(process);
  const grace = Number(process.env.AXIBOARD_TEST_GRACE_MS) || GRACE_MS;
  const expected = process.env.AXIBOARD_TEST_LEFT_OPEN === 'expected';
  /** @type {NodeJS.Timeout | undefined} */
  let timer;
  let done = false;

  const giveUp = () => {
    if (expected) exit(process.exitCode ?? 0);
    writeSync(2, `\n${process.argv[1]}: its tests are done but it does not end. Still open: ${process.getActiveResourcesInfo().join(', ')}\n`);
    exit(1);
  };
  const stop = () => cancel(timer);
  const start = () => {
    stop();
    // Unreferenced: a file with nothing left open ends at once, before this.
    if (done) timer = later(giveUp, grace).unref();
  };
  // A test registered after the others were done stops the clock while it runs.
  beforeEach(stop);
  afterEach(start);
  after(() => {
    done = true;
    start();
  });
}

// Only the process of a test file: not the runner, a worker or a fork, whose output a test may read. A file is one that
// `node --test` started (NODE_TEST_CONTEXT), or the Stryker test runner (testing/stryker/), which runs it by itself.
const started = process.env.NODE_TEST_CONTEXT ?? process.env.AXIBOARD_STRYKER_DIR;
if (isMainThread && started && /\.(test|fixture|scenarios)\.([cm]?js|tsx?)$/.test(process.argv[1] ?? '')) guard();
