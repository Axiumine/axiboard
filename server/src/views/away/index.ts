// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Work while the user is away: the queue and the morning, "Hand over tonight" and their settings. None has a tab: the
// palette, an agent's page, the plan and a notification lead to them.
import type { ViewDefinition } from '../../ui/contract';
import { AwayFront } from './front';
import { HandOverView } from './hand-over-view';
import { AwayView } from './main-view';
import { AwaySettingsView } from './settings-view';

export const VIEWS: readonly ViewDefinition[] = [
  { hidden: true, id: 'away.main', title: 'While you are away', scope: 'app', component: AwayView, needs: 'get-unattended-state', front: AwayFront },
  { hidden: true, id: 'away.hand-over', title: 'Hand over tonight', scope: 'app', component: HandOverView, needs: 'get-hand-over-choices' },
  { hidden: true, id: 'away.settings', title: 'Quota reserve and morning summary', scope: 'app', component: AwaySettingsView, needs: 'get-unattended-settings' },
];
