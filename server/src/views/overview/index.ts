// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import type { ViewDefinition } from '../../ui/contract';
import { OverviewView } from './overview-view';

export const VIEWS: readonly ViewDefinition[] = [{ id: 'overview.main', title: 'Overview', scope: 'project', component: OverviewView, needs: 'read-overview-source' }];
