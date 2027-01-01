// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The number on the Merge queue's tab: how many things of the queue wait for the user, as on the desktop's Queue tab.
import { waitingCount } from '@axiboard/shared/merge-queue-text';
import type { FrontProps } from '../../ui/contract';
import { useLoaded } from '../../ui/hooks';
import { useTabBadge } from '../../ui/tab-badges';
import { succeeded } from './queue-data';

export function QueueBadge({ target }: FrontProps): null {
  const { projectId } = target;
  const queue = useLoaded(`queue-badge ${projectId}`, async (link) => (projectId && link.has('get-merge-queue') ? succeeded(await link.request('get-merge-queue', projectId)) : null), ['merge-queue-changed']);
  useTabBadge('merge-queue.queue', queue.data ? waitingCount(queue.data) : 0);
  return null;
}
