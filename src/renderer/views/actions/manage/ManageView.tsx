// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Actions view's Management pages in React: what actions-manage-view.js
// draws into the Actions tab's main area (#act-main): Caches, Runners and
// Deployments. ManageView draws the content of that area from the controller's
// snapshot (controller.ts); the tab around it (shell, sidebar, polling) is
// another part and reaches it through ManageHost. Same DOM, classes, text,
// dialogs and window.api calls as the legacy pages: their goldens
// (testing/golden/r8/__goldens__/manage-*.json) pin it.
import * as React from 'react';
import { ManageController } from './controller';
import { PendingPage } from './PendingPage';
import { CachesPage } from './CachesPage';
import { RunnersPage } from './RunnersPage';
import { DeploymentsPage, deploymentState } from './DeploymentsPage';
import type { ManageHost, ManagePage, ManageSnapshot, Notice } from './types';

export { CachesPage, RunnersPage, DeploymentsPage, deploymentState };

// --- The page on screen ---

const PAGES: Record<ManagePage, (props: { controller: ManageController; snap: ManageSnapshot }) => React.ReactElement> = {
  caches: CachesPage,
  runners: RunnersPage,
  pending: PendingPage,
  deployments: DeploymentsPage,
};

/**
 * The content of the Actions tab's main area for Caches, Runners, Pending jobs
 * or Deployments (the tab's own `<section id="act-main">` wraps it).
 */
export function ManageView({ controller }: Readonly<{ controller: ManageController }>): React.ReactElement {
  const snap = React.useSyncExternalStore(controller.subscribe, controller.getSnapshot);
  const Page = PAGES[snap.page];
  return (
    <>
      <Page controller={controller} snap={snap} />
      {snap.dialog ? <React.Fragment key={snap.dialog.key}>{snap.dialog.node}</React.Fragment> : null}
    </>
  );
}

// --- The harness of the golden tests ---

interface Golden<V> {
  loadLegacy(opts: object): Promise<{ errors: Error[] }>;
  renderReact(element: React.ReactElement, opts: object): Promise<V>;
}

interface RenderOptions {
  results: Record<string, unknown>;
  time: number;
  project: { id: string; root: string };
  canWrite: boolean;
  scripts: string[];
  /** A loadLegacy hook run before the scripts (the Pull Requests helpers of tab.ts, in tests). */
  beforeScripts?: (env: { window: unknown }) => void;
}

/** index.html's helpers the pages call (dialogs, context menu, relative times), then ManageView inside the tab's <section id="act-main">. */
export async function renderManage<V extends { run(fn: () => void): Promise<unknown> }>(golden: Golden<V>, options: RenderOptions): Promise<V & { go(page: ManagePage): Promise<unknown>; notice(): Notice | null }> {
  const env = await golden.loadLegacy({ page: 'index', scripts: options.scripts, results: options.results, time: options.time, onScriptError: 'collect', beforeScripts: options.beforeScripts });
  const [failed] = env.errors;
  if (failed) throw failed;
  let notice: Notice | null = null;
  const host: ManageHost = {
    projectId: options.project.id,
    repoPath: options.project.root,
    remote: () => null,
    canWrite: () => options.canWrite,
    setNotice: (next) => {
      notice = next;
    },
    setRate: () => {},
    loaded: () => {},
    setDialogOpen: () => {},
    refreshSoon: () => {},
    openRun: () => {},
    retry: () => {},
    openGitHubPage: () => {},
    openLink: () => {},
  };
  const controller = new ManageController(host);
  const react = await golden.renderReact(
    <section className="act-main" id="act-main">
      <ManageView controller={controller} />
    </section>,
    { env, lexical: true },
  );
  return Object.assign(react, {
    go: (page: ManagePage) => react.run(() => controller.go(page)),
    notice: () => notice,
  });
}
