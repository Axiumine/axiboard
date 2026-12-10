// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Where the app's files are: the only module that knows the folder layout.
//
// The main process runs from out/main (the bundle esbuild writes, also inside
// app.asar) and the tests load it from src/main; both sit two levels under
// the repository root, so appRoot is the same either way. Built, the pages are in
// out/renderer and the workers in out/workers; from the sources they are in
// src/renderer (their styles and data in src/renderer/legacy) and src/workers.
//
// No electron import here: workers and tests load this module too.
import fs from 'node:fs';
import path from 'node:path';

/** The repository root, or the root of app.asar in a packed app. */
export const appRoot = path.resolve(__dirname, '../..');

/** True when this code runs from the build (out/), false from the sources (src/). */
export const isBuilt = path.basename(path.dirname(__dirname)) === 'out';

const CODE_EXTENSIONS = ['.ts', '.js'];

/**
 * A file of the renderer: out/renderer/<name> built; from the sources, a page
 * is src/renderer/<name> (Vite's input since R24), any other file
 * src/renderer/legacy/<name>.
 */
export function page(name: string): string {
  if (isBuilt) return path.join(appRoot, 'out', 'renderer', name);
  return name.endsWith('.html') ? path.join(appRoot, 'src', 'renderer', name) : path.join(appRoot, 'src', 'renderer', 'legacy', name);
}

/** The preload script of every window. */
export function preload(): string {
  return isBuilt ? path.join(appRoot, 'out', 'preload', 'index.js') : path.join(appRoot, 'src', 'preload', 'index.ts');
}

/** The entry file of a worker thread (index-sessions, read-transcripts, scan-projects, search-files). */
export function worker(name: string): string {
  if (isBuilt) return path.join(appRoot, 'out', 'workers', `${name}.js`);
  const stem = path.join(appRoot, 'src', 'workers', name);
  const found = CODE_EXTENSIONS.map((ext) => stem + ext).find((file) => fs.existsSync(file));
  return found ?? `${stem}.js`;
}

/**
 * The guard script Claude hooks run (launched-settings.js). It stays at the
 * root of the app forever: sessions that outlive an update call this path.
 */
export function guardScript(): string {
  return path.join(appRoot, 'agent-guard.js');
}

/**
 * The script of the hook that saves /btw answers (claude-hook-settings.js).
 * The user's Claude settings call this path: it stays at the root of the app.
 */
export function sideAnswersScript(): string {
  return path.join(appRoot, 'btw-hook.js');
}

/**
 * The IDE bridge's script (ide-bridge.ts), which runs as a process of its own
 * with ELECTRON_RUN_AS_NODE. Only the built one: the app runs from out/.
 */
export function ideBridgeScript(): string {
  return path.join(appRoot, 'out', 'main', 'ide-bridge.js');
}

/** Any other file of the app, by its path under the repository root (build/icon.png, templates). */
export function asset(...parts: string[]): string {
  return path.join(appRoot, ...parts);
}

interface DataDirApp {
  isPackaged: boolean;
  name: string;
  setPath(name: string, value: string): void;
  getPath(name: string): string;
}

/**
 * AXIBOARD_DATA_DIR isolates a dev/test instance from the installed app:
 * db.js puts axiboard.db under it, and pointing userData there gives the
 * instance its own single-instance lock (requestSingleInstanceLock keys on
 * userData), so both can run side by side. Main thread only.
 */
export function applyDataDir(app: DataDirApp): void {
  if (process.env.AXIBOARD_DATA_DIR) {
    app.setPath('userData', path.resolve(process.env.AXIBOARD_DATA_DIR, 'electron'));
  }
}
