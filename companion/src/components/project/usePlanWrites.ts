// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { Alert } from 'react-native';

import type { PlanItem, ProjectPlan } from '@/projects/model';
import { act } from '@/projects/queries';
import { useCapability } from '@/store/connection';
import type { RemoteMethod } from '@axiboard/shared/remote/contract';
import type { PlanChange } from '@axiboard/shared/remote/dto';

type File = 'plan' | 'todos';
/** A line that is ticked or rewritten: an item, a todo, or a phase's heading. */
type Line = Pick<PlanItem, 'line' | 'text' | 'id'>;
/** What was deleted last, which the bar at the foot of the tab brings back. */
export type Deleted = { projectId: string; id: string; text: string };

/** Changes the plan and says why when it could not; true when it did. */
export async function changePlan(projectId: string, change: PlanChange): Promise<boolean> {
  return send('apply-plan-ops', [projectId, [change]]);
}

async function send(method: RemoteMethod, params: unknown[]): Promise<boolean> {
  try {
    await act(method, params);
    return true;
  } catch (err: any) {
    Alert.alert('That did not work', err.message);
    return false;
  }
}

/**
 * What the Plan and Todos tabs do to a project's plan. By the id of an entry where the computer takes changes by id and
 * keeps one for the line (Axiboard 1.6). Else by the number of the line, with the text seen on it: an older computer
 * changes nothing if the plan moved meanwhile.
 */
export function usePlanWrites({ projectId, data, onChanged, onDeleted }: { projectId: string; data: Pick<ProjectPlan, 'store'>; onChanged: () => void; onDeleted: (deleted: Deleted) => void }) {
  const byId = useCapability('apply-plan-ops');
  const after = async (made: Promise<boolean>) => {
    const ok = await made;
    onChanged();
    return ok;
  };
  const apply = (change: PlanChange) => after(changePlan(projectId, change));
  const byLine = (method: RemoteMethod, params: unknown[]) => after(send(method, [projectId, ...params]));

  return {
    apply,
    /** Whether phases and items are added, moved and deleted here: each goes by an id, which a plan in its files has not. */
    canArrange: byId && data.store === 'db',
    /** A plan the computer could not move into its database: it shows the files, and changes nothing. */
    isReadOnly: data.store === 'files',
    tick: (file: File, item: Line, done: boolean) => (byId && item.id ? apply({ op: 'set_done', id: item.id, done }) : byLine('set-plan-item', [file, item.line, done, item.text])),
    rewrite: (file: File, item: Line, text: string) => (byId && item.id ? apply({ op: 'set_text', id: item.id, text }) : byLine('edit-plan-item', [file, item.line, text, item.text])),
    addTodo: (text: string) => (byId ? apply({ op: 'add_todo', text }) : byLine('append-plan-item', ['todos', text])),
    /** In the plan of a computer that picks the phase it goes into. */
    addToPlan: (text: string) => byLine('append-plan-item', ['plan', text]),
    remove: async ({ id, text }: { id: string; text: string }) => {
      if (await apply({ op: 'delete', id })) onDeleted({ projectId, id, text });
    },
  };
}

export type PlanWrites = ReturnType<typeof usePlanWrites>;
