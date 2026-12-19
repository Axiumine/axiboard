// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What keeps a hung test from hanging the whole node:test suite (testing/run-node-tests.mjs passes it to `node --test`).
//
// - A test that never ends (an awaited reply that never comes, a server that is never reached) fails after
//   TEST_TIMEOUT_MS, with "test timed out", and the file goes on. Without a limit it waits for ever: the job of CI ran
//   to its own limit (30 minutes) and its log said nothing about which file was stuck.
// - A file whose tests have all finished exits even when a server, a socket or a timer is still open. Without it
//   node:test waits for the event loop to empty, which a failed test that never closed its server does not allow.
//
// The limit is for one test, not for a file: a file of many short tests may take longer. It is far above the slowest
// test, 21 s on a free computer, so a run with coverage on a loaded runner stays below it.
const TEST_TIMEOUT_MS = 120_000;

const TEST_FLAGS = [`--test-timeout=${TEST_TIMEOUT_MS}`, '--test-force-exit'];

export { TEST_TIMEOUT_MS, TEST_FLAGS };
