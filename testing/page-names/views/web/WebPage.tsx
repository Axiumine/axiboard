// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The harnesses of the web page's golden tests (views/web/web.golden.test.tsx), which used to live in WebPage.tsx: the
// web window drawn as its island does, and index.html with openWebPagePanel on window (testing/page-names/README.md).
import * as React from 'react';
import { mountWebWindow } from '../../../../src/renderer/views/web/WebPage';
import { openWebPagePanel } from '../../../../src/renderer/views/web/WebPage';

type Golden<V> = {
  loadLegacy: (opts: object) => Promise<{ window: Record<string, unknown>; document: Document }>;
  renderReact: (element: React.ReactElement, opts: object) => Promise<V>;
};

/** The harness of the golden tests: web-window.html, the window drawn as its island does. */
export async function renderWebWindow<V>(golden: Golden<V>, opts: object): Promise<V> {
  const env = await golden.loadLegacy({ ...opts, scripts: ['action-icons.js', 'icons.js'] });
  // setupWindowPin (ui/tool-window.ts) reads ICONS as a global.
  const view = await golden.renderReact(<></>, { env, lexical: ['ICONS'] });
  const { createRoot } = await import('react-dom/client');
  const { flushSync } = await import('react-dom');
  await (view as unknown as { run(fn: () => void): Promise<void> }).run(() => {
    mountWebWindow(env.document.getElementById('web-window')!, (el, element) => { const root = createRoot(el); flushSync(() => root.render(element)); });
  });
  return view;
}

/** The harness of the golden tests: index.html with openWebPagePanel published. */
export async function renderWebPanel<V>(golden: Golden<V>, opts: object): Promise<V> {
  const env = await golden.loadLegacy(opts);
  env.window.openWebPagePanel = openWebPagePanel;
  return golden.renderReact(<></>, { env });
}
