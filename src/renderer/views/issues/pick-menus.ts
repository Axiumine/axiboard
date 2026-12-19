// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The two pickers the Issues view of the GitHub tab and the one of the GitLab tab draw the same: the popover of labels or
// people, and the menu of milestones.
import { showContextMenu } from '../../ui/context-menu';
import { PICONS } from '../../ui/icons';
import { closeOpenSidePicker, openPrSidePicker } from '../pull-requests/side-picker';
import type { PickItem } from '../pull-requests/side-picker';

type Read = Parameters<typeof openPrSidePicker>[0]['read'];

/** The labels or the people to choose from, with `current` ticked, read by `read`. A click on the button while it is open closes it. */
export function openItemPicker({ side, anchor, current, done, read }: {
  side: 'labels' | 'assignees';
  anchor: HTMLElement;
  current: PickItem[];
  /** Gets what is chosen once the popover closes. */
  done: (chosen: PickItem[]) => void;
  read: Read;
}): void {
  if (closeOpenSidePicker()) return;
  // Every label or person seen, so what is chosen comes back whole.
  const seen = new Map<string, PickItem>(current.map(item => [item.id as string, item]));
  openPrSidePicker({
    side, anchor, current: new Map(seen),
    read: async (query) => {
      const result = await read(query);
      for (const item of result.items || []) seen.set(item.id as string, item);
      return result;
    },
    onClose: (chosen) => { done([...chosen].map(id => seen.get(id)).filter((item): item is PickItem => !!item)); },
  });
}

const hintOf = (hint: string | undefined): { hint?: string } => (hint ? { hint } : {});

const dueText = (iso: string | null | undefined): string | undefined => (iso ? `due ${new Date(iso).toLocaleDateString()}` : undefined);

/** The milestones in a menu, and "No milestone"; `done` gets the one chosen (null: none). */
export function showMilestoneMenu<M extends { id: string | number; title: string; dueOn?: string | null }>(
  milestones: readonly M[], current: { id: string | number } | null, anchor: Element, done: (chosen: M | null) => void,
): void {
  const check = PICONS.check(13);
  showContextMenu([
    { head: 'Set milestone' },
    { label: 'No milestone', icon: current ? '' : check, onClick: () => done(null) },
    ...milestones.map(milestone => ({ label: milestone.title, icon: current?.id === milestone.id ? check : '', ...hintOf(dueText(milestone.dueOn)), onClick: () => done(milestone) })),
  ], { anchor });
}
