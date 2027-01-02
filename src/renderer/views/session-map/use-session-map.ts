// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The trees of the session map, read again while it is in sight.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { mapRoots } from '../../../../shared/src/session-map/tree';
import type { MapRoot } from '../../../../shared/src/session-map/tree';
import type { SessionMapAnswer } from '../../../../shared/src/session-map/types';
import { appValue } from '../../app/shell/state';
import { sessionPullRequests } from '../../state/session-pull-requests';
import { useSessionStatusVersion } from '../../state/session-status';
import { useIpcEvent } from '../../state/useIpcEvent';
import { useObservable } from '../../state/useStore';
import { mapFacts, readMapAnswer } from './map-facts';

/** How often what the lists do not say is read again: the pages served, the questions, the files. */
export const READ_EVERY_MS = 10_000;

export interface SessionMapRead {
  roots: MapRoot[];
  /** What the lists do not say could not be read. */
  isFailed: boolean;
}

/** The trees in the order the map opened with, the new ones first: a session that works must not move the cards under the pointer. */
function useSteadyOrder(roots: MapRoot[]): MapRoot[] {
  const order = useRef<string[]>([]);
  return useMemo(() => {
    const known = new Map(order.current.map((id, index) => [id, index]));
    const placeOf = ({ node }: MapRoot): number => known.get(node.id) ?? -1;
    const steady = [...roots].sort((a, b) => placeOf(a) - placeOf(b));
    order.current = steady.map(({ node }) => node.id);
    return steady;
  }, [roots]);
}

/** Draws again when the lists of this window change. */
function useLists(): string {
  const versions = [useObservable(appValue('cachedProjectTreeAll')), useObservable(appValue('sessionMemoryById')), useObservable(appValue('activePtyIds')), useObservable(sessionPullRequests), useSessionStatusVersion()];
  return versions.join(':');
}

export function useSessionMap(): SessionMapRead {
  const [answer, setAnswer] = useState<SessionMapAnswer | null>(null);
  const [isFailed, setFailed] = useState(false);
  const latest = useRef(answer);
  const read = useCallback(async () => {
    try {
      latest.current = await readMapAnswer(latest.current);
      setAnswer(latest.current);
      setFailed(false);
    } catch {
      setFailed(true);
    }
  }, []);
  useEffect(() => {
    void read();
    const timer = setInterval(() => {
      if (!document.hidden) void read();
    }, READ_EVERY_MS);
    return () => clearInterval(timer);
  }, [read]);
  useIpcEvent(window.api.onProjectsChanged, () => void read());
  useIpcEvent(window.api.onHandoffsChanged, () => void read());
  const lists = useLists();
  // eslint-disable-next-line react-hooks/exhaustive-deps -- `lists` says when what mapFacts reads has changed
  const roots = useMemo(() => mapRoots(mapFacts(answer)), [answer, lists]);
  return { roots: useSteadyOrder(roots), isFailed };
}
