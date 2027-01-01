// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Reading a plan file, editing it, searching in the texts, and adopting its steps into a project's plan.
import { isList, isRecord } from '@axiboard/shared/is-record';
import type { Plan } from '@axiboard/shared/plans-list-model';
import { useEffect, useState } from 'react';
import { act } from '../../ui/act';
import { useLoaded, useShell } from '../../ui/hooks';
import { attempt } from '../attempt';
import { planKey } from './plans-model';

const UNREAD = 'Could not read the plan';

/** Read as the window reads it, with the path the editor opens. */
export function usePlanText(plan: Plan) {
  return useLoaded(`plan-file:${planKey(plan)}`, async (link) => {
    const file = await link.computer('read-plan', plan.filename, plan.dir);
    if (!file.filePath) throw new Error(UNREAD);
    return file;
  });
}

/** In the editor of the computer's files, which saves only over the text it read and follows what changes it. */
export function useEdit() {
  const { link, dialogs, navigation } = useShell();
  return async (plan: Plan): Promise<void> => {
    await attempt(dialogs, async () => {
      const { filePath } = await link.computer('read-plan', plan.filename, plan.dir);
      if (!filePath) throw new Error(UNREAD);
      navigation.open('files.listed-editor', { focusOn: { filePath, panel: '1' } });
    });
  };
}

/** How long the writing pauses before the texts are searched. */
export const SEARCH_PAUSE_MS = 200;

const idOf = (hit: unknown): string[] => (isRecord(hit) && typeof hit['id'] === 'string' ? [hit['id']] : []);

/** The plans the search index finds, by planKey; null with no search, and while the first answer is on its way. */
export function useFound(query: string, titles: boolean): ReadonlySet<string> | null {
  const { link } = useShell();
  const [found, setFound] = useState<ReadonlySet<string> | null>(null);
  useEffect(() => {
    // A search that begins again does not start from what the last one found.
    if (!query) {
      setFound(null);
      return undefined;
    }
    let live = true;
    const timer = setTimeout(() => {
      link
        .request('search', 'plan', query, titles)
        .then((hits) => {
          if (live) setFound(new Set(isList(hits) ? hits.flatMap(idOf) : []));
        })
        .catch(() => {});
    }, SEARCH_PAUSE_MS);
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [link, query, titles]);
  return query ? found : null;
}

/** Asks which project; its phases are added at the end of that project's plan, as on the desktop. */
export function useAdopt() {
  const { link, dialogs, navigation } = useShell();
  return async (plan: Plan): Promise<void> => {
    await attempt(dialogs, async () => {
      const { projects } = await link.request('get-project-tree', false);
      const open = projects.filter((project) => project.status === 'active');
      const picked = await dialogs.pick({ title: 'Adopt into project', choices: open.map((project) => ({ id: project.id, title: project.name })) });
      const project = open.find((one) => one.id === picked);
      if (!project) return;
      const { phases = 0 } = await act(link, 'adopt-plan', project.id, plan.filename, ...(plan.dir ? ([{ dir: plan.dir }] as const) : ([] as const)));
      const added = `${phases} ${phases === 1 ? 'phase' : 'phases'} added to its plan.`;
      if (await dialogs.confirm({ title: `Adopted into ${project.name}`, text: `${added}\n\nOpen the project?`, yes: 'Open' })) navigation.open('plan.plan', { projectId: project.id });
    });
  };
}
