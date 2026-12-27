// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// OpenUI's stylesheet (react-ui's styles/index.css, copied beside the pages as openui.css by
// vite.config.mts), linked the first time a Generative UI is shown instead of with every window.
//
// It is not imported by GenUiRenderer: a CSS import would stop every esbuild-based test harness
// that bundles a view reaching GenUiView, and Vite would otherwise name the file after the chunk.
// It is the plain sheet, not layered/: the app's own `* { margin: 0; padding: 0 }` is outside any
// layer and would beat all of a layered sheet. Its only global rules are `--openui-*` variables on
// :root and some keyframes; legacy/genui.css sets the variables for `.genui-root`.

const LINK_ID = 'genui-openui-styles';
/** A sheet that neither loads nor fails (a test's page has no network) must not keep the UI waiting. */
const WAIT_MS = 1500;

let pending: Promise<void> | null = null;

/** Link the stylesheet once; resolves when it has loaded (or failed, or WAIT_MS passed): the UI draws without it rather than not at all. */
export function loadOpenUiStyles(): Promise<void> {
  if (pending) return pending;
  pending = new Promise<void>((resolve) => {
    try {
      if (document.getElementById(LINK_ID)) {
        resolve();
        return;
      }
      const link = document.createElement('link');
      link.id = LINK_ID;
      link.rel = 'stylesheet';
      link.href = new URL('openui.css', document.baseURI).href;
      link.addEventListener('load', () => resolve());
      link.addEventListener('error', () => {
        console.warn('[genui] openui.css did not load');
        resolve();
      });
      setTimeout(resolve, WAIT_MS);
      document.head.appendChild(link);
    } catch (err) {
      console.warn('[genui] openui.css not linked', err);
      resolve();
    }
  });
  return pending;
}
