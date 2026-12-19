// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The GitLab tab as the project page calls it: renderGitlabTab(project, body) draws it into the page's body.
import { mountIsland, unmountIsland } from '../../app/mount';
import { GitlabController } from './controller';
import { GitlabTab } from './GitlabTab';
import type { GitlabProject } from './page-deps';

export const GITLAB_BODY_CLASS = 'ws-body git-workspace-body git-tab-body pr-tab-body gitlab-tab-body';

/** The body each project's tab was last drawn into: a new body retires the old one's tree. */
const bodies = new Map<string, HTMLElement>();

export function renderGitlabTab(project: GitlabProject, body: HTMLElement): void {
  body.className = GITLAB_BODY_CLASS;
  for (const [id, old] of bodies) {
    if (old === body || (id !== project.id && old.isConnected)) continue;
    unmountIsland(old);
    bodies.delete(id);
  }
  bodies.set(project.id, body);
  mountIsland(body, <GitlabTab ctl={new GitlabController(project)} />, { sync: true });
}
