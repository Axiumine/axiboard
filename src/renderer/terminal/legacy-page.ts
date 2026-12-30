// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// For golden tests that load the whole index page (testing/golden loadLegacy):
// the terminal scripts are gone from its tags, and the harness does not run
// the islands bundle, so their globals (isMac, createTerminalEntry,
// showSession, TERMINAL_THEME...) come from this module, installed in the page
// before its scripts as islands-index.js does (testing/terminal-classic.js).
/// <reference types="node" />
import { createRequire } from 'node:module';
import { unchecked } from '../../../testing/stand-in';

const require = createRequire(import.meta.url);
const { terminalScriptViaNode } = require('../../../testing/terminal-classic.js') as {
  terminalScriptViaNode: (opts: { names?: string[]; install?: string[] }) => string;
};

let script: string | null = null;

/** A loadLegacy `beforeScripts` hook that installs the terminals' globals in the page. */
export function terminalBeforeScripts(): (env: { window: unknown }) => void {
  script ??= terminalScriptViaNode({ install: ['installTerminals'] });
  const code = script;
  return (env) => {
    unchecked<{ eval(code: string): unknown }>(env.window).eval(code);
  };
}
