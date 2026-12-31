// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// "Start a session" on the page of an issue or a merge request, with the choices of the desktop's Start menu there.

import { useState, type ReactNode } from 'react';

import { useCanEditAgents } from '@/agents/queries';
import { useProject } from '@/projects/queries';
import { useCapability } from '@/store/connection';
import { StartSheet, type StartRequest } from './StartSheet';

/** The sheet of the project, once it is read. */
function ItemSheet({ projectId, request, onClose }: { projectId: string; request: StartRequest | null; onClose: () => void }) {
  const { project } = useProject(projectId);
  return project ? <StartSheet project={project} start={request} onClose={onClose} /> : null;
}

/** `start` is null on a computer that starts nothing from here. */
export function useStartOnItem(projectId: string): { start: ((request: StartRequest) => void) | null; sheet: ReactNode } {
  const launches = useCapability('launch-session');
  const newer = useCanEditAgents(); // older computers refuse an issue or a merge request as planItem
  const can = launches && newer;
  const [shown, setShown] = useState<{ request: StartRequest | null } | null>(null);
  return {
    start: can ? (request) => setShown({ request }) : null,
    // Mounted from the first time on: what it reads is not asked for before.
    sheet: shown ? <ItemSheet projectId={projectId} request={shown.request} onClose={() => setShown({ request: null })} /> : null,
  };
}
