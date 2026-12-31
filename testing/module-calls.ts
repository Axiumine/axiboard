// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A vi.mock factory's module made of the world's functions, without loading the original module (R23d).
//
// Mocking over importOriginal() evaluates the original module while its mock is pending: a module it imports that
// imports the mocked one back (the transcript viewer, through the project menus or the Plans tab) is then bound to
// the original for good, and the world's stubs are not reached. callsForModule reads the module's source instead:
// each exported function is one that calls window[name] when called (nothing when the world has none, as
// legacy.ts's callLegacy did); `values` adds the non-function exports the code under test reads.
//
//   vi.mock('../../app/shell/core', async () => (await import('<rel>/testing/module-calls')).callsForModule('src/renderer/app/shell/core.ts'));
import fs from 'node:fs';
import path from 'node:path';
import { callsToWindow } from './window-forward';
import { must } from './must';

// An export of a function declaration, and of a const up to its value; what of that value is an arrow function.
// `(?:x|)` is an optional part with no repetition around another.
const FUNCTION_EXPORT = /^export\s+(?:async\s+|)function\*?\s+([A-Za-z_$][\w$]*)/gm;
const CONST_EXPORT = /^export\s+const\s+([A-Za-z_$][\w$]*)\s*(?::[^=]+|)=\s*/gm;
const ARROW_VALUE = /^(?:async\s*|)(?:\([^)]*\)|[A-Za-z_$][\w$]*)\s*(?::[^=]+|)=>/;

/** The names `source` exports as functions (function declarations and arrow or function consts). */
export function exportedFunctionNames(source: string): string[] {
  const names = new Set<string>();
  for (const m of source.matchAll(FUNCTION_EXPORT)) names.add(must(m[1]));
  for (const m of source.matchAll(CONST_EXPORT)) if (ARROW_VALUE.test(source.slice(m.index + m[0].length))) names.add(must(m[1]));
  return [...names];
}

/** The mocked module: `file` (relative to the repository root)'s exported functions calling the world's, plus `values`. */
export function callsForModule(file: string, values: Record<string, unknown> = {}): Record<string, unknown> {
  const source = fs.readFileSync(path.resolve(import.meta.dirname, '..', file), 'utf8');
  return { ...callsToWindow(exportedFunctionNames(source)), ...values };
}
