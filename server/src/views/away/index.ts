// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Work while the user is away: the queue and the morning, and "Hand over tonight". Neither has a tab: the palette, an
// agent's page, the plan and a notification lead to them. Their settings are in Settings (views/settings/away.ts).
import type { ViewDefinition } from '../../ui/contract';
import { AwayFront } from './front';
import { HandOverView } from './hand-over-view';
import { AwayView } from './main-view';

export const VIEWS: readonly ViewDefinition[] = [
  { hidden: true, id: 'away.main', title: 'While you are away', scope: 'app', component: AwayView, needs: 'get-unattended-state', front: AwayFront },
  { hidden: true, id: 'away.hand-over', title: 'Hand over tonight', scope: 'app', component: HandOverView, needs: 'get-hand-over-choices' },
];
