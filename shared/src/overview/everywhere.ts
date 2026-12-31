// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// everywhere.ts — what waits for the user in every project, in one list: the rows and the order of the widget “Needs you” of
// a project (needs.ts), with the project each is of. The sessions of all the projects, and those of none, are read at once
// under the id EVERYWHERE; the factory, the queue, the pull requests and the setup, project by project.
//
// Shared with the phone app (@axiboard/shared): no DOM, no Node.
import { inOrder, needsOf, type Need } from './needs';
import type { SourceAnswer, SourceName } from './sources';
import type { WaitingItem, WaitingSource } from './sources-sessions';
import { valueOf } from './view-state';
import type { WidgetInput } from './widget';

/** The id under which the source `waiting` is read for all the projects. */
const EVERYWHERE = '*';

/** What is read of each project, beside its sessions. */
const PROJECT_NEEDS = ['factory', 'queue', 'mine', 'setup'] as const satisfies readonly SourceName[];
/** With the sessions too, for a computer that does not read those of all the projects at once. */
const PROJECT_NEEDS_AND_WAITING = ['waiting', ...PROJECT_NEEDS] as const satisfies readonly SourceName[];

interface NeedsProject {
  id: string;
  name: string;
  sources: WidgetInput['sources'];
}

/** Something that waits, of a project; `projectId` null for a session in none. */
interface EveryNeed extends Need {
  projectId: string | null;
  project: string;
}

type Waiting = SourceAnswer<WaitingSource> | undefined;

const itemsIn = (waiting: Waiting): readonly WaitingItem[] => valueOf(waiting)?.value.items ?? [];

const withItems = (sources: WidgetInput['sources'], items: readonly WaitingItem[]): WidgetInput['sources'] => ({ ...sources, waiting: { state: 'ready', value: { items: [...items] }, readAt: 0 } });

/**
 * What waits everywhere, first what stops a session. `waiting` is the answer for all the projects; without it (an older
 * computer) each project says its own. A session of a project that is not among `projects` is told with those of none.
 */
function everyNeed(projects: readonly NeedsProject[], waiting: Waiting, now: number): EveryNeed[] {
  const items = itemsIn(waiting);
  const known = new Set(projects.map(({ id }) => id));
  const ofProject = ({ id, name, sources }: NeedsProject): EveryNeed[] => {
    const own = waiting
      ? withItems(
          sources,
          items.filter(({ projectId }) => projectId === id),
        )
      : sources;
    return needsOf({ sources: own, now }).map((need) => ({ ...need, projectId: id, project: name }));
  };
  const ofNone = items.filter(({ projectId }) => !projectId || !known.has(projectId));
  const alone = needsOf({ sources: withItems({}, ofNone), now }).map((need) => ({ ...need, projectId: null, project: '' }));
  return [...projects.flatMap(ofProject), ...alone].sort(inOrder);
}

/** Whether what stops the sessions is known: the rest comes when it comes. */
const isKnown = (projects: readonly NeedsProject[], waiting: Waiting): boolean => (waiting ? waiting.state !== 'error' || !!waiting.last : projects.every(({ sources }) => sources.waiting !== undefined));

export type { EveryNeed, NeedsProject };
export { EVERYWHERE, everyNeed, isKnown, PROJECT_NEEDS, PROJECT_NEEDS_AND_WAITING };
