#!/usr/bin/env node
// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Node this repository needs: package.json, engines.node (">=24.23.0 <25").
// npm runs it before an install (preinstall) and the CI checks run it, so any
// other Node stops there. The app runs on the Node 24 of Electron 43, and
// better-sqlite3 lists Node up to 25. npm's engine-strict is not used: it also
// holds every dependency to its own range.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

// eslint-disable-next-line security/detect-unsafe-regex -- linear as written: anchored, and each part ends at a character the next cannot hold
const RANGE = /^>=\s*(\d+\.\d+\.\d+)(?:\s*<\s*(\d+))?$/;

/** @param {string} v */
const parts = (v) =>
  v
    .replace(/^v/, '')
    .split('.')
    .map((n) => Number.parseInt(n, 10) || 0);

/**
 * Whether `version` ("24.23.0" or "v24.23.0") is `minimum` or newer.
 * @param {string} version
 * @param {string} minimum
 */
export function atLeast(version, minimum) {
  const have = parts(version);
  const need = parts(minimum);
  for (let i = 0; i < 3; i++) {
    if ((have[i] || 0) !== (need[i] || 0)) return (have[i] || 0) > (need[i] || 0);
  }
  return true;
}

/**
 * Whether `version` fits a range written ">=X.Y.Z" or ">=X.Y.Z <N" (N a major).
 * @param {string} version
 * @param {string} range
 */
export function satisfies(version, range) {
  const match = RANGE.exec(range);
  if (!match) throw new Error(`engines.node must be ">=X.Y.Z" or ">=X.Y.Z <N", not "${range}".`);
  if (!atLeast(version, match[1])) return false;
  return !match[2] || parts(version)[0] < Number.parseInt(match[2], 10);
}

/** The engines.node range of package.json. */
export function requiredNode() {
  /** @type {{ engines?: { node?: string } }} */
  const manifest = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));
  return String(manifest.engines && manifest.engines.node);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const range = requiredNode();
  if (!satisfies(process.version, range)) {
    // satisfies() has thrown already for a range that RANGE does not match.
    const major = range.replace(RANGE, '$1').split('.')[0];
    console.error(`Axiboard needs Node ${range}; this is Node ${process.version.replace(/^v/, '')}.`);
    console.error(`Install Node ${major} (nvm install ${major}, fnm install ${major}, or nodejs.org) and run the command again.`);
    process.exit(1);
  }
}
