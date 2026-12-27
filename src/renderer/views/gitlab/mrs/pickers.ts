// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the view picks from the project's own: labels and people in the Pull Requests' popover (a filter and a checkbox
// each), a milestone or a branch in a menu. Closing the popover hands what is chosen to the caller, which saves what
// changed, as GitLab's sidebar does.
import { showContextMenu } from '../../../ui/context-menu';
import { PICONS } from '../../../ui/icons';
import { closeOpenSidePicker, openPrSidePicker } from '../../pull-requests/side-picker';
import type { PickItem } from '../../pull-requests/side-picker';
import { ask } from './api';
import type { MrsController } from './controller';
import type { Answer, Label, Milestone, Person } from './model';

export type Kind = 'labels' | 'users' | 'milestones' | 'branches';

type Candidates<T> = Answer & { items?: T[] };

/** What the project offers of a kind, for a search word (null: the first ones): rows, or milestones. */
export const candidates = <T = Record<string, unknown>>(ctl: MrsController, kind: Kind, query: string | null): Promise<Candidates<T>> => ask<Candidates<T>>('getGitlabMergeRequestCandidates', ctl.project.id, ctl.path, { remote: ctl.remote, kind, ...(query && { query }) });

/** A label as the popover takes it: its name is its key. */
const labelPick = (label: Label): PickItem => ({ id: label.name, name: label.name, color: label.color, description: label.description });
/** A person as the popover takes them: the numeric id is the key. */
const personPick = (person: Person): PickItem => ({ id: String(person.id), login: person.username, name: person.name, avatar: person.avatar });

// What the popover hands back is what personPick and labelPick gave it: every field is there.
const asLabel = (item: PickItem): Label => ({ name: String(item.name), color: String(item.color), description: String(item.description) });
const asPerson = (item: PickItem): Person => ({ id: Number(item.id), username: String(item.login), name: String(item.name), avatar: item.avatar ?? null });

interface PickOptions<T> {
  ctl: MrsController;
  anchor: HTMLElement;
  /** What is ticked when it opens. */
  current: T[];
  /** Gets what is chosen once the popover closes. */
  done: (chosen: T[]) => void;
}

interface Kinds<T> {
  kind: 'labels' | 'users';
  side: 'labels' | 'assignees';
  to: (item: T) => PickItem;
  from: (item: PickItem) => T;
  /** What the candidates are: a label or a person. */
  made: (item: Record<string, unknown>) => T;
}

/** The labels or the people to choose from, with `current` ticked. A click on the button while it is open closes it. */
function pickFrom<T>(how: Kinds<T>, { ctl, anchor, current, done }: PickOptions<T>): void {
  if (closeOpenSidePicker()) return;
  const picks = current.map(how.to);
  // Every one seen, so what is chosen comes back whole.
  const seen = new Map<string, PickItem>(picks.map((item) => [String(item.id), item]));
  openPrSidePicker({
    side: how.side,
    anchor,
    current: new Map(seen),
    read: async (query) => {
      const result = await candidates(ctl, how.kind, query || null);
      const items = (result.items ?? []).map(how.made).map(how.to);
      for (const item of items) seen.set(String(item.id), item);
      return { ok: result.ok === true, ...(result.error && { error: result.error }), items };
    },
    onClose: (chosen) => {
      done(
        [...chosen]
          .map((id) => seen.get(id))
          .filter((item): item is PickItem => !!item)
          .map(how.from),
      );
    },
  });
}

const asLabelRow = (row: Record<string, unknown>): Label => ({ name: String(row.name), color: String(row.color), description: String(row.description) });
const asPersonRow = (row: Record<string, unknown>): Person => ({ id: Number(row.id), username: String(row.username), name: String(row.name), avatar: typeof row.avatar === 'string' ? row.avatar : null });

export const pickLabels = (options: PickOptions<Label>): void => pickFrom({ kind: 'labels', side: 'labels', to: labelPick, from: asLabel, made: asLabelRow }, options);

export const pickPeople = (options: PickOptions<Person>): void => pickFrom({ kind: 'users', side: 'assignees', to: personPick, from: asPerson, made: asPersonRow }, options);

const check = (on: boolean): string => (on ? PICONS.check(13) : '');
const hintOf = (hint: string | undefined): { hint?: string } => (hint ? { hint } : {});
const dueText = (iso: string | null): string | undefined => (iso ? `due ${new Date(iso).toLocaleDateString()}` : undefined);

/** The active milestones in a menu, and "No milestone"; `done` gets the one chosen (null: none). */
export async function pickMilestone(ctl: MrsController, anchor: Element, current: Pick<Milestone, 'id'> | null, done: (chosen: Milestone | null) => void): Promise<void> {
  const result = await candidates<Milestone>(ctl, 'milestones', null);
  if (!result.ok) {
    ctl.notice({ kind: 'error', text: result.error || 'The milestones could not be read.' });
    return;
  }
  const milestones = result.items ?? [];
  showContextMenu([{ head: 'Set milestone' }, { label: 'No milestone', icon: check(!current), onClick: () => done(null) }, ...milestones.map((milestone) => ({ label: milestone.title, icon: check(current?.id === milestone.id), ...hintOf(dueText(milestone.dueDate)), onClick: () => done(milestone) }))], { anchor });
}

/** The branches of the project in a menu: the first ones, with the current one ticked; `done` gets the name chosen. */
export async function pickBranch({ ctl, anchor, current, done, head }: Readonly<{ ctl: MrsController; anchor: Element; current: string; done: (name: string) => void; head: string }>): Promise<void> {
  const result = await candidates(ctl, 'branches', null);
  if (!result.ok) {
    ctl.notice({ kind: 'error', text: result.error || 'The branches could not be read.' });
    return;
  }
  const names = (result.items ?? []).map((item) => ({ name: String(item.name), main: item.default === true }));
  showContextMenu([{ head }, ...names.map((branch) => ({ label: branch.name, icon: check(branch.name === current), ...hintOf(branch.main ? 'default' : undefined), onClick: () => done(branch.name) }))], { anchor });
}
