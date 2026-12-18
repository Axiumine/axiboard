// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the view picks from the project's own: labels and people in the Pull Requests' popover (a filter and a checkbox
// each), a milestone in a menu. Closing the popover hands what is chosen to the caller, which saves what changed, as
// GitLab's sidebar does.
import { scopeOf } from '../../../../common/gitlab-issue-filter';
import { showContextMenu } from '../../../ui/context-menu';
import { PICONS } from '../../../ui/icons';
import { closeOpenSidePicker, openPrSidePicker } from '../../pull-requests/side-picker';
import type { PickItem } from '../../pull-requests/side-picker';
import { ask } from './api';
import type { IssuesController } from './controller';
import type { Answer, Milestone } from './model';

type Candidates = Answer & { items?: PickItem[] };

export const candidates = (ctl: IssuesController, kind: 'labels' | 'users' | 'milestones', query: string | null): Promise<Candidates> =>
  ask<Candidates>('getGitlabIssueCandidates', ctl.project.id, ctl.path, ctl.opts({ kind, query }));

/** What a pick of labels or people is about: where they come from, which ones, the button it hangs from, what the choice does. */
export interface PickOptions {
  ctl: IssuesController;
  side: 'labels' | 'assignees';
  anchor: HTMLElement;
  /** What is ticked when it opens. */
  current: PickItem[];
  /** Gets what is chosen once the popover closes. */
  done: (chosen: PickItem[]) => void;
  /** Whether the list of labels also offers `scope::*`, any value of a scoped label (for a filter). */
  scopes?: boolean;
}

/** The labels with, before the first of each scope, `scope::*` (the filter takes any value of it). */
export function withScopes(items: PickItem[]): PickItem[] {
  const seen = new Set<string>();
  const wild: PickItem[] = [];
  for (const item of items) {
    const scope = scopeOf(item.name ?? '');
    if (scope && !seen.has(scope)) {
      seen.add(scope);
      wild.push({ id: `${scope}::*`, name: `${scope}::*`, color: '' });
    }
  }
  return [...wild, ...items];
}

/** The labels or the people to choose from, with `current` ticked. A click on the button while it is open closes it. */
export function pickItems({ ctl, side, anchor, current, done, scopes = false }: PickOptions): void {
  if (closeOpenSidePicker()) return;
  // Every label or person seen, so what is chosen comes back whole.
  const seen = new Map<string, PickItem>(current.map(item => [item.id as string, item]));
  openPrSidePicker({
    side, anchor, current: new Map(seen),
    read: async (query) => {
      const result = await candidates(ctl, side === 'labels' ? 'labels' : 'users', query || null);
      const items = scopes && result.ok && side === 'labels' ? withScopes(result.items ?? []) : result.items ?? [];
      for (const item of items) seen.set(item.id as string, item);
      return { ...result, items };
    },
    onClose: (chosen) => { done([...chosen].map(id => seen.get(id)).filter((item): item is PickItem => !!item)); },
  });
}

const hintOf = (hint: string | undefined): { hint?: string } => (hint ? { hint } : {});

const dueText = (iso: string | null | undefined): string | undefined => (iso ? `due ${new Date(iso).toLocaleDateString()}` : undefined);

/** The active milestones in a menu, and "No milestone"; `done` gets the one chosen (null: none). */
export async function pickMilestone(ctl: IssuesController, anchor: Element, current: Pick<Milestone, 'id'> | null, done: (chosen: Milestone | null) => void): Promise<void> {
  const result = await candidates(ctl, 'milestones', null);
  if (!result.ok) {
    ctl.notice({ kind: 'error', text: result.error || 'The milestones could not be read.' });
    return;
  }
  const check = PICONS.check(13);
  const milestones = (result.items ?? []) as unknown as Milestone[];
  showContextMenu([
    { head: 'Set milestone' },
    { label: 'No milestone', icon: current ? '' : check, onClick: () => done(null) },
    ...milestones.map(milestone => ({ label: milestone.title, icon: current?.id === milestone.id ? check : '', ...hintOf(dueText(milestone.dueOn)), onClick: () => done(milestone) })),
  ], { anchor });
}
