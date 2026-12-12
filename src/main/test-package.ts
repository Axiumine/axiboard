// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A test package is a build a person installs to try a change beside the
// production app (AGENTS.md, "Test packages"): its executable's name ends in
// "-test" (axiboard-test). It keeps its own data folder and its own default
// projects folder, so it never reads or writes the production app's.
import * as path from 'node:path';

const TEST_EXECUTABLE_SUFFIX = '-test';
const TEST_DATA_DIR_NAME = '.axiboard-test';
const TEST_PROJECTS_ROOT_NAME = 'Axiboard-test';

/** Whether the program at `execPath` is a test package's: its name ends in "-test" (not `electron`, which runs the source). */
function isTestPackage(execPath: string): boolean {
  return path.basename(execPath, path.extname(execPath)).toLowerCase().endsWith(TEST_EXECUTABLE_SUFFIX);
}

/**
 * Give a test package its own data folder, `~/.axiboard-test`, unless AXIBOARD_DATA_DIR already names one.
 * AXIBOARD_DATA_DIR is what isolates an instance: its database, its Electron profile (and so its
 * single-instance lock), its phone port and its herdr-core session (app-paths.ts, db.ts, main.ts).
 * Runs before anything reads it, on the main process's `env`.
 */
function applyTestPackage(env: Record<string, string | undefined>, execPath: string, home: string): void {
  if (env.AXIBOARD_DATA_DIR || !isTestPackage(execPath)) return;
  env.AXIBOARD_DATA_DIR = path.join(home, TEST_DATA_DIR_NAME);
}

/** The folder new projects go in, when the settings do not name one: `~/Axiboard`, and `~/Axiboard-test` in a test package. */
function defaultProjectsRootName(execPath: string): string {
  return isTestPackage(execPath) ? TEST_PROJECTS_ROOT_NAME : 'Axiboard';
}

export { isTestPackage, applyTestPackage, defaultProjectsRootName };
