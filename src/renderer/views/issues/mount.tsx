// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Issues view as the Git tab calls it: renderProjectIssuesTab(project, body) draws it into the
// Git workspace's body.
import { mountIsland, unmountIsland } from '../../app/mount';
import { IssuesController } from './controller';
import { IssuesTab } from './IssuesTab';
import type { IssuesProject } from './page-deps';

export const ISSUES_BODY_CLASS = 'git-workspace-view git-tab-body pr-tab-body iss-tab-body';

/** The body each project's view was last drawn into: a new body retires the old one's tree. */
const bodies = new Map<string, HTMLElement>();

export function renderProjectIssuesTab(project: IssuesProject, body: HTMLElement): void {
  body.className = ISSUES_BODY_CLASS;
  for (const [id, old] of bodies) {
    if (old === body || (id !== project.id && old.isConnected)) continue;
    unmountIsland(old);
    bodies.delete(id);
  }
  bodies.set(project.id, body);
  mountIsland(body, <IssuesTab ctl={new IssuesController(project)} />, { sync: true });
}
