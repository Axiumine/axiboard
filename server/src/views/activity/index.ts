// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import type { ViewDefinition } from '../../ui/contract';
import { ActivityView } from './activity-view';

export const VIEWS: readonly ViewDefinition[] = [{ id: 'activity.main', title: 'Activity', scope: 'project', component: ActivityView, needs: 'get-activity' }];
