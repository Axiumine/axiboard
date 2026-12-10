// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// @ts-check
'use strict';
// The environment a test gives a child process it starts with an explicit env:
// that env plus the NODE_OPTIONS (tsx loader), TSX_TSCONFIG_PATH and AXIBOARD_GUARD_FROM_SOURCE
// testing/run-node-tests.mjs set for the whole run, so the child can load .ts
// sources and the root agent-guard.js stub runs the source guard.
/** @param {NodeJS.ProcessEnv} [env] */
function spawnEnv(env = {}) {
  const out = { ...env };
  const inherited = process.env.NODE_OPTIONS || '';
  if (inherited && !String(out.NODE_OPTIONS || '').includes(inherited)) {
    out.NODE_OPTIONS = [out.NODE_OPTIONS, inherited].filter(Boolean).join(' ');
  }
  if (process.env.TSX_TSCONFIG_PATH && out.TSX_TSCONFIG_PATH === undefined) {
    out.TSX_TSCONFIG_PATH = process.env.TSX_TSCONFIG_PATH;
  }
  if (process.env.AXIBOARD_GUARD_FROM_SOURCE && out.AXIBOARD_GUARD_FROM_SOURCE === undefined) {
    out.AXIBOARD_GUARD_FROM_SOURCE = process.env.AXIBOARD_GUARD_FROM_SOURCE;
  }
  return out;
}

module.exports = { spawnEnv };
