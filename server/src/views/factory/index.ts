// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import type { ViewDefinition } from '../../ui/contract';
import { FactoryBadge } from './factory-badge';
import { FactoryView } from './factory-view';

export const VIEWS: readonly ViewDefinition[] = [{ id: 'factory.main', title: 'Factory', scope: 'project', component: FactoryView, needs: 'get-factory-state', front: FactoryBadge }];
