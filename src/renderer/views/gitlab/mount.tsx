// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The views of GitLab as the Git tab calls them: renderGitlabView(project, body, view) draws one into the Git
// workspace's body.
import { mountIsland, unmountIsland } from '../../app/mount';
import { GitlabController } from './controller';
import { GitlabTab } from './GitlabTab';
import { gitlabTabState } from './model';
import type { GitlabView } from './model';
import type { GitlabProject } from './page-deps';

export const GITLAB_BODY_CLASS = 'git-workspace-view git-tab-body pr-tab-body gitlab-tab-body';

/** The body each project's view was last drawn into: a new body retires the old one's tree. */
const bodies = new Map<string, HTMLElement>();

export function renderGitlabView(project: GitlabProject, body: HTMLElement, view: GitlabView): void {
  gitlabTabState(project.id).view = view;
  body.className = GITLAB_BODY_CLASS;
  for (const [id, old] of bodies) {
    if (old === body || (id !== project.id && old.isConnected)) continue;
    unmountIsland(old);
    bodies.delete(id);
  }
  bodies.set(project.id, body);
  mountIsland(body, <GitlabTab ctl={new GitlabController(project)} />, { sync: true });
}
