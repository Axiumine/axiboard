// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// project-icon-render.js — a picture sent by a phone, made into the project's
// 256×256 PNG by the window's own code (src/common/project-icon.ts: a canvas reads
// SVG too). It runs in a hidden, sandboxed window with no preload, so a file
// from outside is never opened by a page that can reach the app, and it works
// with the app's window closed.

// common/project-icon is a classic script for the pages and a CommonJS module for main: required.
// eslint-disable-next-line @typescript-eslint/no-require-imports -- a script with no export statement, so an import of it has no names
const { iconSourceKind } = require('../common/project-icon') as { iconSourceKind: (name: unknown) => string | null };
import { page } from './app-paths';
import { messageOf } from '../common/unknown-values';
import { runsInServer } from './data-lock';

// Far more than any picture takes; past it the file is one that never ends drawing.
const RENDER_TIMEOUT_MS = 20_000;
const PAGE = page('project-icon.html');

/** The part of an Electron BrowserWindow this module uses. */
interface IconWindow {
  loadFile(file: string): Promise<void>;
  /** The page's projectIconFromBase64 (common/project-icon.ts) answers an IconRenderResult. */
  webContents: { executeJavaScript(code: string): Promise<IconRenderResult> };
  isDestroyed(): boolean;
  destroy(): void;
}

interface IconRendererOptions {
  BrowserWindow: new (options: Record<string, unknown>) => IconWindow;
  timeoutMs?: number;
}

export type IconRenderResult = { png?: string; error?: string };

/** `render(name, base64)` resolves { png } (base64) or { error }. */
export function createIconRenderer({ BrowserWindow, timeoutMs = RENDER_TIMEOUT_MS }: IconRendererOptions) {
  // The name comes from a window or a phone: what it is made of is not certain.
  return async function renderIcon(name: unknown, base64: string): Promise<IconRenderResult> {
    // A server has no window to draw in: the file goes on as it is, and setProjectIcon says whether it can be kept.
    if (runsInServer()) return { png: base64 };
    if (!iconSourceKind(name)) return { error: 'Choose a PNG, JPG or SVG image.' };
    if (typeof base64 !== 'string' || !base64) return { error: 'The file is empty' };
    let win: IconWindow | null = null;
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      win = new BrowserWindow({
        show: false,
        width: 300,
        height: 300,
        webPreferences: { sandbox: true, contextIsolation: true, nodeIntegration: false },
      });
      const target = win;
      const draw = async (): Promise<IconRenderResult> => {
        await target.loadFile(PAGE);
        // Both go in as JSON strings, so nothing in them is read as code.
        return await target.webContents.executeJavaScript(`projectIconFromBase64(${JSON.stringify(String(name))}, ${JSON.stringify(base64)})`);
      };
      const late = new Promise<IconRenderResult>((resolve) => {
        timer = setTimeout(() => resolve({ error: 'The image took too long to read' }), timeoutMs);
      });
      return await Promise.race([draw(), late]);
    } catch (err) {
      return { error: `Could not read this image: ${messageOf(err)}` };
    } finally {
      clearTimeout(timer);
      if (win && !win.isDestroyed()) win.destroy();
    }
  };
}
