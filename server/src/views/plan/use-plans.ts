// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Reading a plan file, and adopting its steps into a project's plan.
import type { Plan } from '@axiboard/shared/plans-list-model';
import { act } from '../../ui/act';
import { useLoaded, useShell } from '../../ui/hooks';
import { attempt } from '../attempt';
import { planKey } from './plans-model';

/** A plan of another Claude account than ~/.claude's says its folder. */
export const planPath = (plan: Plan): string => `${plan.dir || '~/.claude/plans'}/${plan.filename}`;

export function usePlanText(plan: Plan) {
  return useLoaded(`plan-file:${planKey(plan)}`, async (link) => {
    const place = await link.request('locate-file', planPath(plan));
    const file = await act(link, 'read-project-file', place.root, place.relativePath);
    return file.content ?? '';
  });
}

/** Asks which project; its phases are added at the end of that project's plan, as on the desktop. */
export function useAdopt() {
  const { link, dialogs, navigation } = useShell();
  return async (plan: Plan): Promise<void> => {
    await attempt(dialogs, async () => {
      const { projects } = await link.request('get-project-tree', false);
      const open = projects.filter((project) => project.status === 'active');
      const picked = await dialogs.pick({ title: 'Adopt into which project', choices: open.map((project) => ({ id: project.id, title: project.name })) });
      if (picked === null) return;
      const { phases = 0 } = await act(link, 'adopt-plan', picked, plan.filename, ...(plan.dir ? ([{ dir: plan.dir }] as const) : ([] as const)));
      dialogs.notice(`${phases} ${phases === 1 ? 'phase' : 'phases'} added to its plan.`);
      navigation.open('plan.plan', { projectId: picked });
    });
  };
}
