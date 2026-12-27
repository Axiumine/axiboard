// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A session that was just started, put in the cached project data: the sidebar shows it before the next read of the projects.
import { app } from './state';
import type { AppSession } from './state';

/** Puts `session` first in its project of both cached lists; a list without that project gets it, on top. */
export function addToCachedProjects(session: AppSession, projectPath: string, folder: string): void {
  for (const projList of [app.cachedProjects, app.cachedAllProjects]) {
    let proj = projList.find((p) => p.projectPath === projectPath);
    if (!proj) {
      proj = { folder, projectPath, sessions: [] };
      projList.unshift(proj);
    }
    proj.sessions.unshift(session);
  }
}
