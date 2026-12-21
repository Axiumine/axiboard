// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// @ts-check
'use strict';
// A test that puts a fake in place of worker_threads.Worker requires this first.
//
// tsx compiles a module that it has not cached with esbuild's transformSync, which starts a worker thread the first time
// and waits for it with Atomics.wait. A module first required while the fake is in place (session-indexer requires
// app-paths when it starts its worker) then starts the fake, which never answers: the test waits for ever, its main
// thread blocked, so no time limit of node:test can end it. It happened only where tsx had not cached the module, as
// under coverage. Started here, before any fake, the same worker serves every compile that comes later.
require('esbuild').transformSync('');
