// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The page around the builders of list.golden.test.tsx: tab.ts reads its globals at call time.
import './pull-requests-page-setup';
import path from 'node:path';
import { createRequire } from 'node:module';
import * as gitGraphRender from '../src/renderer/views/git-graph/render';
import * as Workspace from '../src/renderer/views/git-workspace/workspace';
import * as repoTabsModule from '../src/renderer/views/worktrees/repo-tabs';
import * as Search from '../src/renderer/views/pull-requests/search';
import * as Tab from '../src/renderer/views/pull-requests/tab';
import type { Icons } from '../src/renderer/views/pull-requests/commits-checks-helpers';
import * as ListHtml from './pull-requests-list-html';
import { fieldsOf } from '../src/common/unknown-values';
import { unchecked } from './stand-in';

const require = createRequire(import.meta.url);
// git-graph-render.js's functions (render.ts since R12a), run against the page's globals.
const { installGitGraphRender } = unchecked<{ installGitGraphRender(context: unknown, render: unknown): unknown }>(require('./git-graph-render-vm.js'));
const { installRepoTabs } = unchecked<{ installRepoTabs(context: unknown, tabs: unknown): unknown }>(require('./repo-tabs-vm.js'));

const LEGACY = path.join(import.meta.dirname, '../src/renderer/legacy');
// R23a: a helper the pages no longer load is read from testing/classic.
const { legacyOrClassic } = unchecked<{ legacyOrClassic(dir: string, ...parts: string[]): string }>(createRequire(import.meta.url)('./classic/pages.js'));
export type Fn = (...args: unknown[]) => unknown;
type Legacy = Record<string, Fn>;

const iconFn = (name: string) => (size: number) => `<svg data-icon="${name}" data-size="${size}"></svg>`;
export const ICONS: Icons = new Proxy({}, { get: (_t, name: string) => iconFn(name) });

function loadPage(): Legacy {
  const win = unchecked<Record<string, unknown> & { eval(code: string): unknown }>(window);
  win.RepoSelection = require(legacyOrClassic(LEGACY, 'repo-selection.js'));
  win.RepoColors = require(legacyOrClassic(LEGACY, 'repo-colors.js'));
  win.pathBasename = (p: string | undefined) => String(p).split(/[\\/]/).filter(Boolean).pop() || '';
  fieldsOf(globalThis).PICONS = ICONS;
  // project-git-view.js's helpers (gitDiffLines, gitTreeRows…) are workspace.ts's, put on the test page here.
  Object.assign(win, { gitDiffLines: Workspace.gitDiffLines, buildGitChangeTree: Workspace.buildGitChangeTree, gitTreeRows: Workspace.gitTreeRows });
  // The repository tabs' helpers (repo-tabs.ts), as the page globals the view calls.
  installRepoTabs(win, repoTabsModule);
  installGitGraphRender(win, gitGraphRender);
  // The *Html builders of the legacy view are the testing helper's: the production components drawn as markup.
  return { ...unchecked<Legacy>(Search), ...unchecked<Legacy>(Tab), ...unchecked<Legacy>(ListHtml) };
}

export const L = loadPage();
export const call = (name: string, ...args: unknown[]): unknown => unchecked<Fn>(L[name])(...args);
