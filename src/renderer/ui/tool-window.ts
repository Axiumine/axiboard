// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Typed twin of the classic tool-window.js (testing/classic/tool-window.js). A page in a window of its own
// (task-manager.html, stats.html, a project's tab): the pin in its header keeps
// the window above the others, or lets it go behind them. main.js remembers the
// choice per window. ICONS (icons.js) and window.api are read when called.
// The legacy file calls setupWindowPin at load; here the caller does.
import { ICONS } from './icons';
import { maybe } from '../../common/maybe';

const api = () => window.api;

const icons = (): Record<string, (size: number) => string> & { pin: (size: number) => string } => ICONS;

/** Make `pin` (a button, or nothing) the pin of the window this page is in. */
export function setupWindowPin(pin: HTMLElement | null): void {
  if (!pin) return;
  // eslint-disable-next-line no-unsanitized/property -- the icon is one of the app's own SVG table (ICONS)
  pin.innerHTML = icons().pin(14);
  const showPin = (onTop: boolean): void => {
    // main's answer may say nothing: toggle() would then flip the class instead of taking it off.
    const above = !!maybe(onTop);
    pin.classList.toggle('on', above);
    pin.setAttribute('aria-pressed', String(above));
    pin.title = onTop ? 'Kept above other windows: click to let it go behind them' : 'Keep above other windows';
    pin.setAttribute('aria-label', pin.title);
  };
  api()
    .getWindowOnTop()
    .then(showPin)
    .catch(() => {});
  const flip = async (): Promise<void> => {
    showPin(await api().setWindowOnTop(!pin.classList.contains('on')));
  };
  pin.addEventListener('click', () => {
    void flip();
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
