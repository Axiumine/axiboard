// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// From the Git tab to what a change reaches in the code graph: the Impact view of Node Knowledge, already asked.
import { router } from 'expo-router';

import { useProjectUiStore } from '@/projects/ui-store';
import type { ImpactAgainst } from '@axiboard/shared/knowledge-view';

/** `folder`: one of the project's. `ref`: the commit or the base branch, empty for the usual one. */
export function openImpact(projectId: string, folder: string, against: ImpactAgainst, ref = ''): void {
  useProjectUiStore.getState().patch(projectId, { knowledgeView: 'impact', knowledgeFolder: folder, knowledgeImpact: { against, ref } });
  router.dismissTo({ pathname: '/project/[id]', params: { id: projectId, tab: 'knowledge' } });
}
