// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The agents added to the reviewers of the factory: the instructions and the memory of one go into that review.
import type { ReactElement } from 'react';
import { ProjectRoleSelect } from '../agent-profiles/ProjectRoleSelect';

const REVIEWERS = [
  ['code', 'Code review'],
  ['security', 'Security review'],
  ['ux', 'UX review'],
  ['ui', 'UI review'],
] as const;

export function FactoryAgents({ projectId }: Readonly<{ projectId: string }>): ReactElement {
  return (
    <div className="fx-consents">
      {REVIEWERS.map(([role, label]) => (
        <ProjectRoleSelect key={role} projectId={projectId} role={`factory:${role}`} label={`${label}: add agent`} none="No agent" />
      ))}
    </div>
  );
}
