// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { fileURLToPath } from 'node:url';

// What keeps a test that never ends from hanging the node:test suite (testing/run-node-tests.mjs passes it to `node --test`).
//
// A test that never ends (an awaited reply that never comes, a server that is never reached) fails after
// TEST_TIMEOUT_MS, with "test timed out", and the file goes on. Without a limit it waits for ever: the job of CI ran to
// its own limit and its log said nothing about which file was stuck. The limit is for one test, not for a file: a file
// of many short tests may take longer. It is far above the slowest test, 21 s on a free computer: it catches a hang, and
// never a run with coverage on a loaded runner.
//
// A file that does not end once its tests are done is ended by testing/hang-guard.cjs, and named.
//
// Never --test-force-exit: it ends a file's process before all of its tests have run, and says nothing of those it left
// out. The same files gave 76 to 89 tests from one run to the next, always with no failure.
const TEST_TIMEOUT_MS = 600_000;

const HANG_GUARD = fileURLToPath(new URL('./hang-guard.cjs', import.meta.url));

const TEST_FLAGS = [`--test-timeout=${TEST_TIMEOUT_MS}`, `--require=${HANG_GUARD}`];

export { TEST_TIMEOUT_MS, HANG_GUARD, TEST_FLAGS };
