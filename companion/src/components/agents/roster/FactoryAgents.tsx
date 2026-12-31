// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The agents added to the reviewers of the factory: the instructions and the memory of one go into that review.

import { useProjectRoleChoice } from '@/agents/roster/useRoleChoice';
import { RolePick } from './RolePick';

const REVIEWERS = [
  ['code', 'Code review'],
  ['security', 'Security review'],
  ['ux', 'UX review'],
  ['ui', 'UI review'],
] as const;

export function FactoryAgents({ projectId }: { projectId: string }) {
  return (
    <>
      {REVIEWERS.map(([role, label]) => (
        <Reviewer key={role} projectId={projectId} role={`factory:${role}`} label={`${label}: add agent`} />
      ))}
    </>
  );
}

function Reviewer({ projectId, role, label }: { projectId: string; role: string; label: string }) {
  const value = useProjectRoleChoice(projectId, role, 'No agent');
  return <RolePick value={value} title={label} label={label} />;
}
