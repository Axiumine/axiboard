// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Electron's `BrowserWindow` and `webContents`, with no window: main.ts makes its one window, hidden, which says it has
// loaded, so that sessions start and the schedule clock runs. What is sent to it goes nowhere: the terminal interface hears
// the engine through its Link.
import { EventEmitter } from 'node:events';
import { app } from './app';
import { lenient, notOnAServer } from './lenient';

let lastId = 0;
const windows: BrowserWindow[] = [];

export interface Bounds {
  x?: number;
  y?: number;
  width: number;
  height: number;
}

export class WebContents extends EventEmitter {
  readonly id = ++lastId;
  private url = '';

  /** No page hears it. Who stands in for the page does (engine/link.ts). */
  send(channel: string, ...args: unknown[]): void {
    this.emit('sent', channel, args);
  }

  isDestroyed(): boolean {
    return false;
  }

  isLoading(): boolean {
    return false;
  }

  getURL(): string {
    return this.url;
  }

  getType(): string {
    return 'window';
  }

  /** No page runs it. Heard here too, so that whoever asks and does not wait leaves no error nobody caught. */
  executeJavaScript(): Promise<never> {
    const refused = Promise.reject(notOnAServer('A page'));
    refused.catch(() => undefined);
    return refused;
  }

  /** The page is there on the next turn, when whoever asked has set its listeners. */
  load(url: string): Promise<void> {
    this.url = url;
    return new Promise((resolve) => {
      setImmediate(() => {
        this.emit('did-finish-load');
        resolve();
      });
    });
  }
}

export class BrowserWindow extends EventEmitter {
  readonly webContents: WebContents = lenient(new WebContents());
  readonly id = this.webContents.id;
  private bounds: Bounds;
  private destroyed = false;

  constructor(options: { width?: number; height?: number } = {}) {
    super();
    this.bounds = { width: options.width ?? 800, height: options.height ?? 600 };
    const window = lenient<BrowserWindow>(this);
    windows.push(window);
    return window;
  }

  static getAllWindows(): BrowserWindow[] {
    return windows.filter((window) => !window.isDestroyed());
  }

  static getFocusedWindow(): null {
    return null;
  }

  static fromWebContents(contents: unknown): BrowserWindow | null {
    return BrowserWindow.getAllWindows().find((window) => window.webContents === contents) ?? null;
  }

  loadFile(file: string): Promise<void> {
    return this.webContents.load(`file://${file}`);
  }

  loadURL(url: string): Promise<void> {
    return this.webContents.load(url);
  }

  isDestroyed(): boolean {
    return this.destroyed;
  }

  isVisible(): boolean {
    return false;
  }

  isFocused(): boolean {
    return false;
  }

  isMinimized(): boolean {
    return false;
  }

  isMaximized(): boolean {
    return false;
  }

  isFullScreen(): boolean {
    return false;
  }

  getBounds(): Bounds {
    return { ...this.bounds };
  }

  setBounds(bounds: Bounds): void {
    this.bounds = { ...bounds };
  }

  destroy(): void {
    if (this.destroyed) return;
    this.destroyed = true;
    this.emit('closed');
  }

  close(): void {
    this.destroy();
  }
}

export const webContents = {
  getAllWebContents: (): WebContents[] => BrowserWindow.getAllWindows().map((window) => window.webContents),
  fromId: (id: number): WebContents | null => webContents.getAllWebContents().find((contents) => contents.id === id) ?? null,
};

/** A quit destroys the windows with no 'close': what a window saves as it closes is the desktop app's. */
app.closeWindows = () => {
  for (const window of BrowserWindow.getAllWindows()) window.destroy();
};
