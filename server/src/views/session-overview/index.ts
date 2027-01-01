// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import type { ViewDefinition } from '../../ui/contract';
import { OverviewFront } from './front';
import { OverviewAll, OverviewCards } from './overview-view';

export const VIEWS: readonly ViewDefinition[] = [
  { id: 'session-overview.all', title: 'Session Overview', scope: 'app', component: OverviewAll, needs: 'attach-terminal', front: OverviewFront },
  { id: 'session-overview.cards', title: 'Cards', scope: 'project', component: OverviewCards, needs: 'attach-terminal' },
];
