// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import type { ViewDefinition } from '../../ui/contract';
import { NewProjectView } from './new-view';
import { ProjectSettingsView, SessionFolderCommand } from './settings-view';

export const VIEWS: readonly ViewDefinition[] = [
  { id: 'projects.settings', title: 'Settings', scope: 'project', component: ProjectSettingsView, needs: 'update-project', front: SessionFolderCommand },
  { hidden: true, id: 'projects.new', title: 'New project', scope: 'app', component: NewProjectView, needs: 'create-project' },
];
