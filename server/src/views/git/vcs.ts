// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Which of Git and Mercurial the views of a project read (get-project-vcs). The same views show both: Mercurial's
// calls carry the project's id scoped to it (shared/src/vcs-id.ts).
import type { ProjectVcs } from '@axiboard/shared/remote/dto-git';
import { hgProjectId, type Vcs } from '@axiboard/shared/vcs-id';
import { useState } from 'react';
import { useLoaded, useShell } from '../../ui/hooks';

/** What the user chose for a project that has both, while the program runs. */
const chosen = new Map<string, Vcs>();

/** Which of the two the views of a project read when it has both, as a command that names one asks. */
export const chooseVcs = (projectId: string, vcs: Vcs): void => {
  chosen.set(projectId, vcs);
};

export interface Versions {
  /** The id the calls of these views carry. */
  readonly id: string;
  readonly vcs: Vcs;
  /** The project has both, and `toggle` goes from one to the other. */
  readonly both: boolean;
  /** The engine has said which it has: before, nothing is read. */
  readonly ready: boolean;
  readonly toggle: () => void;
}

/** An engine that cannot tell has Git. */
function has(answer: ProjectVcs | undefined): { git: boolean; hg: boolean } {
  return answer?.ok ? { git: answer.git === true, hg: answer.hg === true } : { git: true, hg: false };
}

export function useVcs(projectId: string): Versions {
  const { link } = useShell();
  // With no project there is nothing to ask of, now or once this says it is ready.
  const named = projectId !== '';
  const answer = useLoaded(`vcs:${projectId}`, async (it) => (named && it.has('get-project-vcs') ? await it.request('get-project-vcs', projectId) : { ok: false }), ['projects-changed']);
  const [, redraw] = useState(0);
  const { git, hg } = has(answer.data);
  const vcs: Vcs = hg && (chosen.get(projectId) === 'hg' || !git) ? 'hg' : 'git';
  const both = git && hg;
  return {
    id: vcs === 'hg' ? hgProjectId(projectId) : projectId,
    vcs,
    both,
    ready: named && (!link.has('get-project-vcs') || answer.data !== undefined || answer.error !== null),
    toggle: () => {
      if (!both) return;
      chosen.set(projectId, vcs === 'hg' ? 'git' : 'hg');
      redraw((n) => n + 1);
    },
  };
}
