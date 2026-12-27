// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Git and Mercurial entries of a project's menu. A project with no Git repository has no Git tab, so
// git init, which the History offers, is offered here.
import { fieldsOf } from '../../../common/unknown-values';
import { PICONS } from '../../ui/icons';
import type { MenuEntry, MenuItem } from '../../ui/menu-model';
import { alertOnTarget } from '../../ui/overlay-target';
import { refreshVcs, vcsOf } from '../project-page/vcs-presence';
import type { PProject } from './types';

async function initGit(project: PProject): Promise<void> {
  const answer = fieldsOf(await window.api.initProjectFolderGit(project.id));
  const why = answer['error'];
  if (answer['ok'] !== true) alertOnTarget(typeof why === 'string' && why ? why : 'git init failed');
  await refreshVcs(project, { force: true });
}

export function vcsMenuItems(project: PProject, tabItem: (project: PProject, tab: string, icon: string) => MenuItem): MenuEntry[] {
  const { git, hg } = vcsOf(project.id);
  return [
    git
      ? tabItem(project, 'git', PICONS.branch(14))
      : {
          label: 'Initialize Git in the project folder',
          icon: PICONS.branch(14),
          onClick: () => {
            void initGit(project);
          },
        },
    ...(hg ? [tabItem(project, 'hg', PICONS.branch(14))] : []),
  ];
}
