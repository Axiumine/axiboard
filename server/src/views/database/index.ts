// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import type { ViewDefinition } from '../../ui/contract';
import { ProjectDataView } from './project-data-view';
import { UpkeepView } from './upkeep-view';

export const VIEWS: readonly ViewDefinition[] = [
  { id: 'database.upkeep', title: 'Database', scope: 'app', component: UpkeepView, needs: 'get-database-space' },
  // The desktop has it in the project's settings, which open it.
  { hidden: true, id: 'database.project-data', title: 'Data', scope: 'project', component: ProjectDataView, needs: 'get-project-data' },
];
