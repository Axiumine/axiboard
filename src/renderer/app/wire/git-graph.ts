// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Git Graph's modules, given to its page seam (views/git-graph/page-deps.ts): they import that seam, so it cannot
// import them.
import * as Compare from '../../views/git-graph/compare/compare';
import * as Data from '../../views/git-graph/data';
import * as Details from '../../views/git-graph/details';
import * as Find from '../../views/git-graph/find';
import * as MenuCtx from '../../views/git-graph/menu-ctx';
import * as Menus from '../../views/git-graph/menus/menus';
import { setGitGraphModules } from '../../views/git-graph/page-deps';
import * as Paint from '../../views/git-graph/paint';
import * as Render from '../../views/git-graph/render';
import * as Settings from '../../views/git-graph/settings/settings';
import * as State from '../../views/git-graph/state';
import { renderOverview } from '../../views/project-page/overview-page';

export function wireGitGraph(): void {
  setGitGraphModules({ Compare, Data, Details, Find, MenuCtx, Menus, Paint, Render, Settings, State, renderOverview });
}
