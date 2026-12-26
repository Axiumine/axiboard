// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the view picks from the repository's own: labels and people in the Pull Requests' popover (a filter and a
// checkbox each), a milestone in a menu. Closing the popover hands what is chosen to the caller, which saves
// what changed, as GitHub's sidebar does.
import type { PickItem } from '../pull-requests/side-picker';
import { ask, withRemote } from './api';
import type { IssuesController } from './controller';
import type { Answer, Milestone } from './model';
import { openItemPicker, showMilestoneMenu } from './pick-menus';

/** The repository the candidates come from. */
export interface Where {
  ctl: IssuesController;
  /** The repository's folder. */
  path: string;
}

type Candidates<T> = Answer & { items?: T[] };

export const candidates = <T = PickItem>(where: Where, kind: 'labels' | 'users' | 'milestones', query: string | null): Promise<Candidates<T>> =>
  ask<Candidates<T>>('getIssueCandidates', where.ctl.project.id, where.path, withRemote(where.ctl.repoData(where.path).remote, { kind, query }));

/** What a pick of labels or people is about: where they come from, which ones, the button it hangs from, what the choice does. */
export interface PickOptions<T extends PickItem = PickItem> {
  where: Where;
  side: 'labels' | 'assignees';
  anchor: HTMLElement;
  /** What is ticked when it opens. */
  current: T[];
  /** Gets what is chosen once the popover closes. */
  done: (chosen: T[]) => void;
}

/** The labels or the people to choose from, with `current` ticked. A click on the button while it is open closes it. */
export function pickItems<T extends PickItem = PickItem>({ where, side, anchor, current, done }: PickOptions<T>): void {
  openItemPicker({ side, anchor, current, done, read: (query) => candidates<T>(where, side === 'labels' ? 'labels' : 'users', query || null) });
}

/** The open milestones in a menu, and "No milestone"; `done` gets the one chosen (null: none). */
export async function pickMilestone(where: Where, anchor: Element, current: Pick<Milestone, 'id'> | null, done: (chosen: Milestone | null) => void): Promise<void> {
  const result = await candidates<Milestone>(where, 'milestones', null);
  if (!result.ok) {
    where.ctl.notice(where.path, { kind: 'error', text: result.error || 'The milestones could not be read.' });
    return;
  }
  showMilestoneMenu(result.items || [], current, anchor, done);
}
