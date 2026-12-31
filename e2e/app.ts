// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Starts the real app for an end-to-end test, on a data folder of its own.
//
// Default: the built app (`npm run bundle` writes out/; the electron of node_modules runs out/main/index.js).
// With AXIBOARD_E2E_EXECUTABLE set: that packaged executable instead (the release workflow tries the Linux app
// electron-builder just packed, for example dist/linux-unpacked/axiboard).
//
// The data folder, the home folder and the XDG folders are all new and temporary: the real ~/.axiboard, ~/.claude and
// ~/Axiboard are never read or written (AGENTS.md: run the app against a data folder of its own).
import { _electron as electron, type ElectronApplication, type Page } from '@playwright/test';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';

// Playwright loads TypeScript as CommonJS here (package.json has no "type": "module"), so __dirname, not import.meta.
const ROOT = path.resolve(__dirname, '..');
const MAIN_ENTRY = path.join(ROOT, 'out', 'main', 'index.js');
const ELECTRON_BIN: Record<string, string> = {
  darwin: 'node_modules/electron/dist/Electron.app/Contents/MacOS/Electron',
  win32: 'node_modules/electron/dist/electron.exe',
};

export interface AxiboardApp {
  app: ElectronApplication;
  /** The main window, once its sidebar is drawn. */
  page: Page;
  /** The app's data folder, `data` inside its home folder. */
  dataDir: string;
  /** Uncaught exceptions and console errors of every window of the app. */
  errors: string[];
  /** The main process's stdout and stderr, and every window's console. */
  log: string[];
  /** Quits the app and resolves with its exit code (null when a signal ended it). */
  close(): Promise<number | null>;
}

/** Where the app runs from, as Playwright's launch options. */
function launchTarget(): { executablePath: string; args: string[]; cwd: string } {
  const packaged = process.env.AXIBOARD_E2E_EXECUTABLE;
  // Chromium's sandbox needs a setuid helper or user namespaces, which hosted Linux runners restrict.
  const sandbox = process.platform === 'linux' ? ['--no-sandbox'] : [];
  if (packaged) {
    const executablePath = path.resolve(packaged);
    if (!fs.existsSync(executablePath)) throw new Error(`AXIBOARD_E2E_EXECUTABLE: no file at ${executablePath}`);
    return { executablePath, args: sandbox, cwd: path.dirname(executablePath) };
  }
  if (!fs.existsSync(MAIN_ENTRY)) throw new Error(`no ${MAIN_ENTRY}: run npm run bundle first`);
  const executablePath = path.join(ROOT, ELECTRON_BIN[process.platform] ?? 'node_modules/electron/dist/electron');
  return { executablePath, args: [...sandbox, ROOT], cwd: ROOT };
}

/**
 * The environment of the app: every folder it writes to is inside `home`, and PATH holds the system folders only, so a
 * developer's agent CLIs, gh and codebase-memory-mcp are not found (a runner has none of them either: the tests then
 * run the same everywhere, and no child process of those programs holds the app's output open after it quits).
 */
function isolatedEnv(dataDir: string, home: string): Record<string, string> {
  const env: Record<string, string> = {};
  for (const [key, value] of Object.entries(process.env)) if (value !== undefined) env[key] = value;
  return {
    ...env,
    AXIBOARD_DATA_DIR: dataDir,
    AXIBOARD_UPDATES: 'off',
    // Every data folder of a test is new: the first steps would cover the page.
    AXIBOARD_ONBOARDING: 'off',
    ...(process.platform === 'win32' ? {} : { PATH: '/usr/local/bin:/usr/bin:/bin' }),
    HOME: home,
    USERPROFILE: home,
    XDG_CONFIG_HOME: path.join(home, '.config'),
    XDG_CACHE_HOME: path.join(home, '.cache'),
    XDG_DATA_HOME: path.join(home, '.local', 'share'),
  };
}

/** Records what goes wrong in a window: uncaught exceptions and console errors. */
function watchWindow(win: Page, label: string, errors: string[], log: string[]): void {
  win.on('console', (message) => {
    log.push(`[${label} ${message.type()}] ${message.text()}`);
    if (message.type() === 'error') errors.push(`${label} console.error: ${message.text()}`);
  });
  win.on('pageerror', (error) => {
    log.push(`[${label} pageerror] ${error.message}`);
    errors.push(`${label} pageerror: ${error.message}`);
  });
}

/** A new temporary home folder for one app, or for several launches that share a data folder. */
export function makeHome(): string {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'axiboard-e2e-'));
}

/** Removes a home folder made by makeHome, once its app has quit. */
export function removeHome(home: string): void {
  fs.rmSync(home, { recursive: true, force: true });
}

/** Starts the app on `home` (see makeHome) and waits for the main window's sidebar. */
export async function launchApp(home: string): Promise<AxiboardApp> {
  const dataDir = path.join(home, 'data');
  const errors: string[] = [];
  const log: string[] = [];
  const app = await electron.launch({ ...launchTarget(), env: isolatedEnv(dataDir, home), timeout: 60_000 });
  const exitCode = new Promise<number | null>((resolve) =>
    app.process().once('exit', (code) => {
      resolve(code);
    }),
  );
  app.process().stdout?.on('data', (chunk: Buffer) => log.push(`[main stdout] ${chunk.toString()}`));
  app.process().stderr?.on('data', (chunk: Buffer) => log.push(`[main stderr] ${chunk.toString()}`));
  app.on('window', (win) => {
    watchWindow(win, `window ${app.windows().indexOf(win)}`, errors, log);
  });
  const page = await app.firstWindow();
  watchWindow(page, 'window 0', errors, log);
  await page.locator('#sidebar-tabs').waitFor({ timeout: 30_000 });
  return {
    app,
    page,
    dataDir,
    errors,
    log,
    close: async () => {
      await app.close().catch(() => undefined);
      return exitCode;
    },
  };
}
