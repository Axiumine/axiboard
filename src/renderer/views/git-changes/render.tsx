// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The golden test's React side of the Git Changes tab: index.html loaded with
// its classic scripts, then renderProjectGitTab and openCommitDialog replaced
// by the React tab and the TypeScript commit dialog, published as the page globals
// the tests drive it by (testing/page-names), and the Git Graph dialogs it opens its forms
// in (git-graph-dialogs.js, now views/git-graph/dialogs). Interactions run inside act().
import * as React from 'react';
import { createRequire } from 'node:module';
import { installGitWorkspace } from '../../../../testing/page-names/views/git-workspace/workspace';
import { installGitChanges as publishGitChangesNames } from '../../../../testing/page-names/views/git-changes/island';
import { installGitChanges } from './island';
import { installGitGraphDialogs } from '../../../../testing/page-names/views/git-graph/dialogs/island';
import { pageDeps } from './page-deps';
import { wireGit } from '../../app/wire/git';

const { r20bInstallIslands } = createRequire(import.meta.url)('../../../../testing/r20b-islands-classic.js') as { r20bInstallIslands: (win: { eval(code: string): unknown }) => void };
const { bindPageDeps } = createRequire(import.meta.url)('../../../../testing/page-deps.js') as { bindPageDeps: (deps: object, source?: () => unknown) => () => void };

interface Golden<V> {
  loadLegacy: (opts: object) => Promise<V>;
  renderReact: (element: React.ReactElement, opts: object) => Promise<V>;
}

export async function renderGitChanges<V>(golden: Golden<V>, opts: { results: Record<string, unknown>; time: number }): Promise<V> {
  const env = await golden.loadLegacy({
    page: 'index',
    results: {
      remoteAccessStatus: () => Promise.resolve({ enabled: false, running: false, port: null, error: null, clients: [], paired: 0 }),
      getProjects: () => Promise.resolve([]),
      getProjectTree: () => Promise.resolve([]),
      ...opts.results,
    },
    time: opts.time,
    onScriptError: 'collect',
    // The project page left projects-view.js and project-window.js for the islands bundle (R20b): published once they are gone.
    beforeScripts: (env: { window: { eval(code: string): unknown } }) => r20bInstallIslands(env.window),
  });
  // renderReact installs the page's globals (window, document, the fake clock) for React.
  const view = await golden.renderReact(<React.Fragment />, { env });
  installGitGraphDialogs();
  installGitWorkspace();
  installGitChanges();
  wireGit();
  publishGitChangesNames();
  // The tab asks the page through page-deps.ts: the stubs the scenarios put on the window are heard.
  bindPageDeps(pageDeps, () => window);
  return view;
}
