// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import type { ViewDefinition } from '../../ui/contract';
import { UsageView } from './usage-view';

export const VIEWS: readonly ViewDefinition[] = [{ id: 'usage.main', title: 'Stats', scope: 'app', component: UsageView, needs: 'get-usage' }];
