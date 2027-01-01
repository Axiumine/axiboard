// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The number on the Factory tab: how many jobs wait for the user (a question, a decision, or a branch or pull request to
// merge), as on the desktop's tab.
import { waitingCount } from '@axiboard/shared/factory-board-model';
import { accepted } from '../../ui/attempt';
import type { FrontProps } from '../../ui/contract';
import { useLoaded } from '../../ui/hooks';
import { useTabBadge } from '../../ui/tab-badges';

export function FactoryBadge({ target }: FrontProps): null {
  const { projectId } = target;
  const state = useLoaded(`factory-badge ${projectId}`, async (link) => (projectId && link.has('get-factory-state') ? accepted(await link.request('get-factory-state', projectId)) : null), ['factory-changed']);
  useTabBadge('factory.main', state.data?.enabled ? waitingCount(state.data.jobs) : 0);
  return null;
}
