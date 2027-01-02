// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import type { ViewDefinition } from '../../ui/contract';
import { ChangesPage } from './changes-page';
import { CommentsView } from './comments-view';
import { GitFront } from './front';
import { GraphView } from './graph-view';
import { SettingsView } from './settings-view';

export const VIEWS: readonly ViewDefinition[] = [
  { id: 'git.changes', title: 'Changes', scope: 'project', component: ChangesPage, needs: 'get-project-git-info', front: GitFront },
  { hidden: true, id: 'git.comments', title: 'Comments', scope: 'project', component: CommentsView, needs: 'get-project-git-info' },
  { id: 'git.graph', title: 'History', scope: 'project', component: GraphView, needs: 'get-project-git-graph' },
  { id: 'git.settings', title: 'Git settings', scope: 'project', component: SettingsView, needs: 'get-git-graph-repo-config' },
];
