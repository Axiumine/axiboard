// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The harness of the Env tab's golden tests (views/project-env/env.golden.test.tsx), which used to live in EnvTab.tsx:
// renderEnvTab on window, drawing into the body given (testing/page-names/README.md).
import * as React from 'react';
import { EnvTab, resetEnvTabs } from '../../../../src/renderer/views/project-env/EnvTab';
import type { Project } from '../../../../src/renderer/views/project-env/EnvTab';

type Golden<V> = {
  loadLegacy: (opts: object) => Promise<{ window: Record<string, unknown> }>;
  renderReact: (element: React.ReactElement, opts: object) => Promise<V>;
};

/** The harness of the golden tests: renderEnvTab published on window, drawing into the body given. */
export async function renderEnv<V>(golden: Golden<V>, opts: object): Promise<V> {
  const env = await golden.loadLegacy(opts);
  resetEnvTabs();
  // A root per body, without StrictMode (whose doubled effects a production build does not have).
  const { createRoot } = await import('react-dom/client');
  const { flushSync } = await import('react-dom');
  const roots = new Map<HTMLElement, ReturnType<typeof createRoot>>();
  let key = 0;
  env.window.renderEnvTab = (project: Project, body: HTMLElement) => {
    let root = roots.get(body);
    if (!root) {
      root = createRoot(body);
      roots.set(body, root);
    }
    const target = root;
    flushSync(() => target.render(<EnvTab key={++key} project={project} body={body} />));
  };
  return golden.renderReact(<></>, { env, lexical: true });
}
