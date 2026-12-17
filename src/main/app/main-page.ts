// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The main window's page: when it has loaded, the background throttling that is
// held off for it, and the script that routes window.open to the system browser.

/** window.open of the page goes through our IPC: xterm's WebLinksAddon opens a link with window.open and then sets location.href. */
export const WINDOW_OPEN_SCRIPT = `
      window.open = function(url) {
        if (url && /^https?:\\/\\//i.test(url)) { window.api.openExternal(url); return null; }
        const proxy = {};
        Object.defineProperty(proxy, 'location', { get() {
          const loc = {};
          Object.defineProperty(loc, 'href', {
            set(u) { if (/^https?:\\/\\//i.test(u)) window.api.openExternal(u); }
          });
          return loc;
        }});
        return proxy;
      };
      void 0;
    `;

interface PageEvents {
  on(event: 'did-start-navigation', listener: (details: { isMainFrame: boolean; isSameDocument: boolean }) => void): unknown;
  on(event: 'did-finish-load' | 'render-process-gone', listener: () => void): unknown;
}

/**
 * Tells `follower` when a page has loaded, and when it is not (its main frame loading again, or its process gone).
 * Only the main frame counts: 'did-start-loading' also fires for an iframe or a <webview> in the page, and
 * 'did-finish-load' comes for the main frame alone, so a preview's load would leave the page "not loaded" for good.
 * (`isLoading()` is not asked: it is still true while 'did-finish-load' is handled.)
 */
export function trackPageLoad(page: PageEvents, follower: { pageLoaded: () => void; pageLeft: () => void }): void {
  page.on('did-start-navigation', (details) => {
    if (details.isMainFrame && !details.isSameDocument) follower.pageLeft();
  });
  page.on('render-process-gone', follower.pageLeft);
  page.on('did-finish-load', follower.pageLoaded);
}

interface ThrottledWindow {
  isDestroyed(): boolean;
  webContents: { setBackgroundThrottling(allowed: boolean): void };
}

/**
 * The one owner of the main window's background throttling. A page in a window that is minimized or hidden is
 * throttled, and a terminal that draws on requestAnimationFrame stops with it; the page is held off from that for as
 * long as anything has a reason to keep it running: a session runs ('sessions'), or the sidebar is in a window of its
 * own and shows this page ('sidebar'). `hold` says whether a reason stands (the page is told only when the first
 * reason comes or the last one goes), `apply` puts the state on a window that has just been made, which starts throttled.
 */
export function backgroundThrottle(getWindow: () => ThrottledWindow | null | undefined) {
  const holds = new Set<string>();
  function apply(): void {
    const win = getWindow();
    if (win && !win.isDestroyed()) win.webContents.setBackgroundThrottling(holds.size === 0);
  }
  return {
    hold(reason: string, on: boolean): void {
      if (on === holds.has(reason)) return;
      const free = holds.size === 0;
      if (on) holds.add(reason);
      else holds.delete(reason);
      if (free !== (holds.size === 0)) apply();
    },
    holding: (reason: string): boolean => holds.has(reason),
    apply,
  };
}
