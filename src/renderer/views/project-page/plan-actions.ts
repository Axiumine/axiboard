// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the Plan and Todos tabs do to the plan kept in Axiboard's database: a change by id through
// apply-plan-ops and the tab drawn again, a deletion the Undo bar can take back, a move one place
// up or down, the "…" menu of a phase, an item or a todo, and the tab's own menu (the export as
// Markdown and the backup folder of the old files).
import { PICONS } from '../../ui/icons';
import { alertOnTarget } from '../../ui/overlay-target';
import type { MenuItem } from '../../ui/context-menu';
import { call } from './shell-page';
import { own } from './tabs-calls';
import { changePlan, planReadOnly } from './plan-model';
import type { PlanOp, PlanTabState } from './plan-model';
import type { ShellProject } from './shell-state';
import { present } from '../../../common/present';
import { textIn } from '../../../common/unknown-values';

/** Make the changes, then read the plan again and draw the tab. Resolves true when they were made. */
export async function applyAndReload(project: ShellProject, state: PlanTabState, ops: PlanOp[]): Promise<boolean> {
  const error = await changePlan(project, ops);
  if (error) {
    alertOnTarget(error);
    return false;
  }
  await own.reloadPlanAndRender(project, state);
  return true;
}

/** Delete a phase (with its items), an item or a todo; the Undo bar of `tab` brings it back. */
export async function deleteEntry(project: ShellProject, state: PlanTabState, { id, text, tab }: { id: string; text: string; tab: string }): Promise<void> {
  const error = await changePlan(project, [{ op: 'delete', id }]);
  if (error) {
    alertOnTarget(error);
    return;
  }
  state.undo = { id, text, tab };
  await own.reloadPlanAndRender(project, state);
}

/** Bring back the last deletion. */
export async function undoDelete(project: ShellProject, state: PlanTabState): Promise<void> {
  const undo = state.undo;
  if (!undo) return;
  state.undo = null;
  await applyAndReload(project, state, [{ op: 'restore', id: undo.id }]);
}

/** The change that moves list[index] one place up (-1) or down (1), or null at the end of the list. */
export function moveOp(list: ReadonlyArray<{ id?: string | undefined }>, index: number, step: -1 | 1): PlanOp | null {
  const id = list[index]?.id;
  if (!id) return null;
  if (step < 0) {
    if (index <= 0) return null;
    return { op: 'move', id, after: index >= 2 ? (present(list[index - 2], 'entry two above').id ?? null) : null };
  }
  const next = list[index + 1]?.id;
  return next ? { op: 'move', id, after: next } : null;
}

interface EntryMenu {
  project: ShellProject;
  state: PlanTabState;
  /** The entry's siblings, in order, and where it is among them. */
  list: ReadonlyArray<{ id?: string | undefined }>;
  index: number;
  text: string;
  /** The tab the Undo bar shows on. */
  tab: string;
  /** Opens the field that edits the text. */
  onEdit: () => void;
  /** Rows above Edit (a phase's Add an item). */
  first?: MenuItem[];
  editLabel?: string;
  deleteLabel?: string;
  /** Whether it has a place to move from (an archived phase has none). */
  moves?: boolean;
  anchor: Element;
}

/** The "…" menu of a phase, an item or a todo: edit, move up, move down, delete. */
export function showEntryMenu({ project, state, list, index, text, tab, onEdit, first = [], editLabel = 'Edit', deleteLabel = 'Delete', moves = true, anchor }: EntryMenu): void {
  const id = list[index]?.id;
  if (!id) return;
  const up = moveOp(list, index, -1);
  const down = moveOp(list, index, 1);
  const items: MenuItem[] = [
    ...first,
    { label: editLabel, icon: PICONS.pencil(13), onClick: onEdit },
    ...(moves
      ? [
          {
            label: 'Move up',
            disabled: !up,
            onClick: () => {
              if (up) void applyAndReload(project, state, [up]);
            },
          },
          {
            label: 'Move down',
            disabled: !down,
            onClick: () => {
              if (down) void applyAndReload(project, state, [down]);
            },
          },
        ]
      : []),
    { sep: true },
    {
      label: deleteLabel,
      icon: PICONS.trash(13),
      danger: true,
      onClick: () => {
        void deleteEntry(project, state, { id, text, tab });
      },
    },
  ];
  call.showContextMenu(items, { anchor });
}

/** The tab's own menu: the plan as the two Markdown files of 1.4, and the folder with the backups. */
export function showPlanMenu(project: ShellProject, state: PlanTabState, anchor: Element, redraw: () => void): void {
  const items: MenuItem[] = [
    {
      label: 'Export as Markdown',
      icon: PICONS.file(13),
      hint: 'plan-tracker.md, todos.md',
      disabled: planReadOnly(state.data),
      onClick: async () => {
        let result: Awaited<ReturnType<typeof window.api.exportPlanFiles>>;
        try {
          result = await window.api.exportPlanFiles(project.id);
        } catch (err) {
          result = { error: textIn(err) };
        }
        if (!result?.ok) {
          alertOnTarget(result?.error || 'Could not export the plan');
          return;
        }
        state.notice = `The plan was written as Markdown to ${result.dir}.`;
        redraw();
      },
    },
    {
      label: 'Open the backup folder',
      icon: PICONS.folder(13),
      hint: 'The old plan files and the exports',
      onClick: async () => {
        let result: Awaited<ReturnType<typeof window.api.openPlanBackup>>;
        try {
          result = await window.api.openPlanBackup(project.id);
        } catch (err) {
          result = { error: textIn(err) };
        }
        if (!result?.ok) alertOnTarget(result?.error || 'Could not open the backup folder');
      },
    },
  ];
  call.showContextMenu(items, { anchor });
}
