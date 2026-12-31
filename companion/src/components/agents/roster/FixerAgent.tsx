// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The agent of the merge queue's fixer.

import { useProjectRoleChoice } from '@/agents/roster/useRoleChoice';
import { RolePick } from './RolePick';

export function FixerAgent({ projectId }: { projectId: string }) {
  const value = useProjectRoleChoice(projectId, 'fixer', 'A plain session');
  return <RolePick value={value} title="Fixer › Agent" label="Fixer › Agent" />;
}
