// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Electron's `app`, for a process with no display: its paths, its version and the order of a quit, which is Electron's
// (before-quit, the windows, will-quit, quit).
import { EventEmitter } from 'node:events';
import os from 'node:os';
import path from 'node:path';

export interface QuitEvent {
  defaultPrevented: boolean;
  preventDefault: () => void;
}

function quitEvent(): QuitEvent {
  const event: QuitEvent = {
    defaultPrevented: false,
    preventDefault: () => {
      event.defaultPrevented = true;
    },
  };
  return event;
}

function defaultPath(name: string, userData: string): string {
  const home = os.homedir();
  if (name === 'home') return home;
  if (name === 'temp') return os.tmpdir();
  if (name === 'downloads') return path.join(home, 'Downloads');
  if (name === 'appData') return process.env.XDG_CONFIG_HOME || path.join(home, '.config');
  if (name === 'userData') return userData;
  return path.join(userData, name);
}

/** 'it_IT.UTF-8@euro' is 'it-IT'; 'en-US' for the locale that names no language. */
function languageOf(locale: string): string {
  const [name = ''] = locale.split(/[.@]/, 1);
  return ['', 'C', 'POSIX'].includes(name) ? 'en-US' : name.replace('_', '-');
}

/** Between the two halves of a quit. */
const QUIT_PAUSE_MS = 250;

export class ServerApp extends EventEmitter {
  name = 'axiboard';
  isPackaged = true;
  private readonly paths = new Map<string, string>();
  private version = '0.0.0';
  private root = process.cwd();
  private quitting = false;
  private left = false;
  /** What closes the windows as the app quits (window.ts). */
  closeWindows: () => void = () => undefined;
  /** Ends the process; Engine.stop() puts its own here, as the interface ends the process itself. */
  leave: (code: number) => void = (code) => {
    process.exit(code);
  };

  /** What the build knows of the program. */
  describe({ version, root }: { version: string; root: string }): void {
    this.version = version;
    this.root = root;
  }

  getName(): string {
    return this.name;
  }

  getVersion(): string {
    return this.version;
  }

  getAppPath(): string {
    return this.root;
  }

  /** The user's language, from the locale of the terminal the server was started in; never none. */
  getPreferredSystemLanguages(): string[] {
    const { LC_ALL, LC_MESSAGES, LANG } = process.env;
    return [languageOf(LC_ALL || LC_MESSAGES || LANG || '')];
  }

  getPath(name: string): string {
    return this.paths.get(name) ?? defaultPath(name, this.paths.get('userData') ?? path.join(os.homedir(), '.axiboard', 'server'));
  }

  setPath(name: string, value: string): void {
    this.paths.set(name, value);
  }

  isReady(): boolean {
    return true;
  }

  whenReady(): Promise<void> {
    return Promise.resolve();
  }

  setAboutPanelOptions(): void {}

  setAppUserModelId(): void {}

  focus(): void {}

  requestSingleInstanceLock(): boolean {
    return true;
  }

  quit(): void {
    if (this.quitting) return;
    const before = quitEvent();
    this.emit('before-quit', before);
    if (before.defaultPrevented) return;
    this.quitting = true;
    this.closeWindows();
    // Electron takes a while to close its windows: what the steps above started (servers that close, programs that are told
    // to stop) has that long before the database is closed.
    setTimeout(() => {
      const will = quitEvent();
      this.emit('will-quit', will);
      // A step that holds the quit calls exit() when it is done (app/last-request.ts).
      if (!will.defaultPrevented) this.exit(0);
    }, QUIT_PAUSE_MS);
  }

  exit(code = 0): void {
    if (this.left) return;
    this.left = true;
    this.emit('quit', quitEvent(), code);
    this.leave(code);
  }
}

export const app = new ServerApp();
