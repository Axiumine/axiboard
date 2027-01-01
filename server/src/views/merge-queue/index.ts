// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import type { ViewDefinition } from '../../ui/contract';
import { QueueBadge } from './queue-badge';
import { QueueView } from './queue-view';

export const VIEWS: readonly ViewDefinition[] = [{ id: 'merge-queue.queue', title: 'Merge queue', scope: 'project', component: QueueView, needs: 'get-merge-queue', front: QueueBadge }];
