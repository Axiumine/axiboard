// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The layout of a project's Overview: its own or the common one, read again when either is saved anywhere.
import { useCallback, useEffect, useRef, useState } from 'react';
import type { OverviewLayoutDto } from '../../../../shared/src/remote/dto-overview';
import { textIn } from '../../../common/unknown-values';
import { optionalApi } from '../../state/optional-api';
import { useIpcEvent } from '../../state/useIpcEvent';

export type LayoutRead = { state: 'reading' } | { state: 'ready'; answer: OverviewLayoutDto } | { state: 'error'; message: string };

/** The last one of each project, so that its Overview is there at once when it is opened again. */
const known = new Map<string, OverviewLayoutDto>();

const startOf = (projectId: string): LayoutRead => {
  const answer = known.get(projectId);
  return answer ? { state: 'ready', answer } : { state: 'reading' };
};

async function readLayout(projectId: string): Promise<LayoutRead> {
  try {
    const answer = await window.api.getOverviewLayout(projectId);
    if ('error' in answer) return { state: 'error', message: answer.error };
    known.set(projectId, answer);
    return { state: 'ready', answer };
  } catch (error) {
    return { state: 'error', message: textIn(error) };
  }
}

const showing = new Set<(projectId: string) => void>();

/** From now on the project shows this one, which was just saved: at once, before it is read again. */
export function showLayout(projectId: string, answer: OverviewLayoutDto): void {
  known.set(projectId, answer);
  for (const show of [...showing]) show(projectId);
}

/** The project stays the same while the component is mounted: the page makes a new one for another. */
export function useLayout(projectId: string): LayoutRead & { readAgain: () => void } {
  const [read, setRead] = useState(() => startOf(projectId));
  const asked = useRef(0);
  const readAgain = useCallback(() => {
    const turn = ++asked.current;
    void readLayout(projectId).then((next) => {
      // A later read answers for this one; and a layout on screen stays there when it cannot be read again.
      if (turn === asked.current) setRead((before) => (next.state === 'error' && before.state === 'ready' ? before : next));
    });
  }, [projectId]);
  useEffect(() => {
    const show = (changed: string): void => {
      if (changed === projectId) setRead(startOf(projectId));
    };
    showing.add(show);
    readAgain();
    return () => {
      showing.delete(show);
      asked.current += 1;
    };
  }, [projectId, readAgain]);
  useIpcEvent(optionalApi()?.onOverviewLayoutChanged, (changed) => {
    if (changed === null || changed === projectId) readAgain();
  });
  return { ...read, readAgain };
}
