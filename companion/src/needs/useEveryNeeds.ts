// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What waits for the user in every project (shared/src/overview/everywhere.ts), as the computer tells it.
import { useMemo } from 'react';

import { useConfirmations } from '@/confirmations/queries';
import { useEverySources, readSourcesAgain, type Wanted } from '@/overview/queries';
import type { Project } from '@/projects/model';
import { useMinute, useProjectTree } from '@/projects/queries';
import { useCapability, useConnection } from '@/store/connection';
import { EVERYWHERE, everyNeed, isKnown, PROJECT_NEEDS, PROJECT_NEEDS_AND_WAITING, type EveryNeed, type NeedsProject } from '@axiboard/shared/overview/everywhere';
import type { SourceAnswer } from '@axiboard/shared/overview/sources';
import type { WaitingItem, WaitingSource } from '@axiboard/shared/overview/sources-sessions';

type Waiting = SourceAnswer<WaitingSource> | undefined;

/** An older computer does not know the id of all the projects. */
const refusesAll = (answer: Waiting): boolean => answer?.state === 'error' && /no such project/i.test(answer.message);

const NONE: readonly Project[] = [];

/** What was last known of each computer: it stays on screen while the computer is not reached. */
const lastKnown = new Map<string, EveryNeed[]>();

export interface EveryNeeds {
  needs: EveryNeed[];
  /** What stops the sessions is known. */
  known: boolean;
  projects: readonly Project[];
  /** Reads it all again. */
  refresh: () => Promise<unknown>;
}

/** `inView` false while nothing of it is on screen. */
export function useEveryNeeds(inView = true): EveryNeeds {
  const reads = useCapability('read-overview-source');
  const tree = useProjectTree();
  const projects = tree.data?.projects ?? NONE;
  const now = useMinute();
  const live = useConnection((s) => s.live);
  const notices = useConnection((s) => s.notices);
  const confirmations = useConfirmations();
  const open = useMemo(() => projects.filter((project) => project.status !== 'done'), [projects]);

  const all = useEverySources(reads ? [{ projectId: EVERYWHERE, names: ['waiting'] }] : [], inView);
  const everywhere = all[EVERYWHERE]?.waiting as Waiting;
  const older = refusesAll(everywhere);
  const wanted: Wanted[] = reads ? open.map(({ id }) => ({ projectId: id, names: older ? PROJECT_NEEDS_AND_WAITING : PROJECT_NEEDS })) : [];
  const each = useEverySources(wanted, inView);

  // A computer without the sources says what waits with its questions and its live sessions.
  const plain = useMemo((): Waiting => {
    if (reads) return undefined;
    const items: WaitingItem[] = [
      ...confirmations.map((confirmation): WaitingItem => ({ kind: 'confirmation', sessionId: confirmation.sessionId, askedAt: confirmation.askedAt, confirmation, session: '' })),
      ...Object.entries(live)
        .filter(([id, state]) => !state.exited && (state.attention || notices.attention.has(id)))
        .map(([sessionId]): WaitingItem => ({ kind: 'attention', sessionId, session: '' })),
    ];
    return { state: 'ready', value: { items }, readAt: 0 };
  }, [reads, confirmations, live, notices]);

  const waiting = older ? undefined : reads ? everywhere : plain;
  const needsProjects: NeedsProject[] = open.map(({ id, name }) => ({ id, name, sources: each[id] ?? {} }));
  const told = reads && !older && !everywhere ? [] : everyNeed(needsProjects, waiting, now);
  const known = !!tree.data && isKnown(needsProjects, waiting ?? (reads ? everywhere : plain));
  const online = useConnection((s) => s.status.state === 'online');
  const device = useConnection((s) => s.desktop?.deviceId ?? '');
  if (online && known) lastKnown.set(device, told);
  const needs = online ? told : (lastKnown.get(device) ?? told);
  return {
    needs,
    // Away from the computer only what it told before is known: nothing read is not nothing waiting.
    known: online ? known : lastKnown.has(device),
    projects,
    refresh: () => Promise.all([tree.refetch(), ...(reads ? [readSourcesAgain(EVERYWHERE, ['waiting']), ...wanted.map(({ projectId, names }) => readSourcesAgain(projectId, names))] : [])]),
  };
}
