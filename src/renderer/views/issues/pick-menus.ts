// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The two pickers the GitHub and the GitLab issues views draw the same: the popover of labels or
// people, and the menu of milestones.
import { showContextMenu } from '../../ui/context-menu';
import { PICONS } from '../../ui/icons';
import { closeOpenSidePicker, openPrSidePicker } from '../pull-requests/side-picker';
import type { PickItem } from '../pull-requests/side-picker';

/** The labels or the people to choose from, with `current` ticked, read by `read`. A click on the button while it is open closes it. */
export function openItemPicker<T extends PickItem>({
  side,
  anchor,
  current,
  done,
  read,
}: {
  side: 'labels' | 'assignees';
  anchor: HTMLElement;
  current: T[];
  /** Gets what is chosen once the popover closes. */
  done: (chosen: T[]) => void;
  read: (query: string) => Promise<{ ok?: boolean; error?: string; items?: T[] }>;
}): void {
  if (closeOpenSidePicker()) return;
  // Every label or person seen, so what is chosen comes back whole.
  const seen = new Map<string, T>(current.map((item) => [String(item.id), item]));
  openPrSidePicker({
    side,
    anchor,
    current: new Map(seen),
    read: async (query) => {
      const result = await read(query);
      for (const item of result.items || []) seen.set(String(item.id), item);
      return result;
    },
    onClose: (chosen) => {
      done([...chosen].map((id) => seen.get(id)).filter((item): item is T => !!item));
    },
  });
}

const hintOf = (hint: string | undefined): { hint?: string } => (hint ? { hint } : {});

const dueText = (iso: string | null | undefined): string | undefined => (iso ? `due ${new Date(iso).toLocaleDateString()}` : undefined);

/** The milestones in a menu, and "No milestone"; `done` gets the one chosen (null: none). */
export function showMilestoneMenu<M extends { id: string | number; title: string; dueOn?: string | null }>(milestones: readonly M[], current: { id: string | number } | null, anchor: Element, done: (chosen: M | null) => void): void {
  const check = PICONS.check(13);
  showContextMenu([{ head: 'Set milestone' }, { label: 'No milestone', icon: current ? '' : check, onClick: () => done(null) }, ...milestones.map((milestone) => ({ label: milestone.title, icon: current?.id === milestone.id ? check : '', ...hintOf(dueText(milestone.dueOn)), onClick: () => done(milestone) }))], {
    anchor,
  });
}
