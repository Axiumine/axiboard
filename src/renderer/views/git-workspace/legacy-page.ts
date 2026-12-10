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
import * as workspaceModule from './workspace';

const require = createRequire(import.meta.url);
const { installGitWorkspace } = require('../../../../testing/git-workspace-vm.js') as {
  installGitWorkspace(context: unknown, workspace: unknown): unknown;
};

const WORKSPACE = path.join(import.meta.dirname, 'workspace.ts');
let instance = 0;

/** A loadLegacy `beforeScripts` hook that installs the helpers in the page. */
export async function gitWorkspaceBeforeScripts(): Promise<(env: { window: unknown }) => void> {
  const workspace: unknown = await import(/* @vite-ignore */ `${WORKSPACE}?page=${++instance}`);
  return (env) => { installGitWorkspace(env.window, workspace); };
}

/** For tests that run legacy sources in a vm context: the helpers, installed in that context. */
export function installGitWorkspaceInContext(context: object): void {
  installGitWorkspace(context, workspaceModule);
}
