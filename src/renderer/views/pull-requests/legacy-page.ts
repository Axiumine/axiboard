// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// For golden tests that load a legacy page (testing/golden): the Pull Requests
// view's legacy file is gone, so the helpers the Actions tab borrows from it
// (prTabState, prRelative, prNoticeHtml, prLoadRepositories…) come from
// tab.ts. Each page gets a fresh instance of the module, so the per-project
// state does not carry from one page to the next, and each helper runs against
// that page's window, document, localStorage and PICONS.
/// <reference types="node" />
import path from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { installPullRequestHelpers } = require('../../../../testing/pull-requests-vm.js') as {
  installPullRequestHelpers: (win: unknown, tab: unknown) => void;
};

const TAB = path.join(import.meta.dirname, 'tab.tsx');
let instance = 0;

/** Installs the helpers in `win` (a jsdom window of testing/golden), from a fresh tab.ts. */
export async function installPullRequestHelpersIn(win: unknown): Promise<void> {
  // eslint-disable-next-line no-unsanitized/method -- the path is this folder's tab.tsx and a counter: no text from outside
  const tab: unknown = await import(/* @vite-ignore */ `${TAB}?page=${++instance}`);
  installPullRequestHelpers(win, tab);
}

/** A loadLegacy `beforeScripts` hook that installs the helpers in the page. */
export async function pullRequestsBeforeScripts(): Promise<(env: { window: unknown }) => void> {
  // eslint-disable-next-line no-unsanitized/method -- the path is this folder's tab.tsx and a counter: no text from outside
  const tab: unknown = await import(/* @vite-ignore */ `${TAB}?page=${++instance}`);
  return (env) => {
    installPullRequestHelpers(env.window, tab);
  };
}
