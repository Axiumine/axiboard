// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Typed twin of the classic tool-window.js (testing/classic/tool-window.js). A page in a window of its own
// (task-manager.html, stats.html, a project's tab): the pin in its header keeps
// the window above the others, or lets it go behind them. main.js remembers the
// choice per window. ICONS (icons.js) and window.api are read when called.
// The legacy file calls setupWindowPin at load; here the caller does.
import { ICONS } from './icons';

interface WindowPinApi {
  getWindowOnTop(): Promise<boolean>;
  setWindowOnTop(onTop: boolean): Promise<boolean>;
}

const api = (): WindowPinApi => (window as unknown as { api: WindowPinApi }).api;

const icons = (): Record<string, (size: number) => string> => ICONS as unknown as Record<string, (size: number) => string>;

/** Make `pin` (a button, or nothing) the pin of the window this page is in. */
export function setupWindowPin(pin: HTMLElement | null): void {
  if (!pin) return;
  pin.innerHTML = icons().pin(14);
  const showPin = (onTop: boolean): void => {
    pin.classList.toggle('on', !!onTop);
    pin.setAttribute('aria-pressed', String(!!onTop));
    pin.title = onTop ? 'Kept above other windows: click to let it go behind them' : 'Keep above other windows';
    pin.setAttribute('aria-label', pin.title);
  };
  api().getWindowOnTop().then(showPin).catch(() => {});
  pin.addEventListener('click', async () => {
    showPin(await api().setWindowOnTop(!pin.classList.contains('on')));
  });
}

/**
 * What tool-window.js ran when it loaded: the pin of the page's #tool-window-pin (stats.html, task-manager.html and
 * file-window.html have one in their markup; on the other pages it does nothing). A page's islands entry calls it
 * after its own installs.
 */
export function windowPinAtLoad(): void {
  setupWindowPin(document.getElementById('tool-window-pin'));
}
