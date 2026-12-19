// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What a view of the GitLab tab is given: the controller of the tab, the project's folder, and the GitLab project it is on.
import type { GitlabController } from './controller';
import type { GitlabTarget } from './model';
import type { GitlabRepository } from './page-deps';

export interface SubviewProps {
  ctl: GitlabController;
  repo: GitlabRepository;
  target: GitlabTarget;
}
