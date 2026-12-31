// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// For golden tests that load a legacy page (testing/golden loadLegacy):
// project-git-view.js is gone, so its helpers (gitTabState, projectGitView,
// setProjectGitView, gitDiffLines, gitTreeRows…) come from workspace.ts. Each
// page gets a fresh instance of the module, so per-project state does not
// carry from one page to the next (as each page had its own script before),
// and each helper runs against that page's window and document.
/// <reference types="node" />
import path from 'node:path';
import { createRequire } from 'node:module';
import type * as Workspace from './workspace';

const require = createRequire(import.meta.url);
const { installGitWorkspace } = require('../../../../testing/git-workspace-vm.js') as {
  installGitWorkspace: (context: unknown, workspace: unknown) => unknown;
};

const WORKSPACE = path.join(import.meta.dirname, 'workspace.ts');
let instance = 0;

/** A loadLegacy `beforeScripts` hook that installs the helpers in the page. */
export async function gitWorkspaceBeforeScripts(): Promise<(env: { window: unknown }) => void> {
  // eslint-disable-next-line no-unsanitized/method -- the path is this folder's workspace.ts and a counter: no text from outside
  const workspace = (await import(/* @vite-ignore */ `${WORKSPACE}?page=${++instance}`)) as typeof Workspace;
  // The page of a test is wired as the app's is, and this instance of the workspace with it.
  const { gitViews, wireGit } = await import('../../app/wire/git');
  wireGit();
  workspace.setGitViews(gitViews());
  return (env) => {
    installGitWorkspace(env.window, workspace);
  };
}
