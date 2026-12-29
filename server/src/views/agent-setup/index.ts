// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import type { ViewDefinition } from '../../ui/contract';
import { CatalogView } from './catalog-view';
import { ReviewView } from './review-view';

export const VIEWS: readonly ViewDefinition[] = [
  { id: 'agent-setup.review', title: 'Agent setup changes', scope: 'project', component: ReviewView, needs: 'get-agent-setup-changes' },
  { id: 'agent-setup.catalog', title: 'Commands', scope: 'project', component: CatalogView, needs: 'get-command-catalog' },
];
