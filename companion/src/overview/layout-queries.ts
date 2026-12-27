// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';

import { act } from '@/projects/queries';
import { hasCapability, useConnection } from '@/store/connection';
import type { OverviewLayoutDto } from '@axiboard/shared/remote/dto-overview';
import { failureText } from './failure-text';
import { overviewLayoutKey } from './keys';

// The layout of a project's Overview, its own or the common one, read again when either is saved anywhere
// (overview-layout-changed, store/connection).

export type LayoutRead = { state: 'reading' } | { state: 'ready'; answer: OverviewLayoutDto } | { state: 'error'; message: string };

/** Whether the computer has the Overview made of widgets. Without a connection it is as it was with the last one. */
export function useHasWidgets(): boolean {
  const told = useConnection((s) => (s.status.state === 'online' ? hasCapability(s.status, 'read-overview-source') : null));
  const [known, setKnown] = useState(told ?? true);
  if (told !== null && told !== known) setKnown(told);
  return told ?? known;
}

/** What is read of a layout: how to read it again, and whether it is being read, for the first time or again. */
type LayoutQuery = LayoutRead & { isReading: boolean; readAgain: () => Promise<unknown> };

/** A layout that was read stays when it cannot be read again. */
export function useLayout(projectId: string, inView: boolean): LayoutQuery {
  const online = useConnection((s) => s.status.state === 'online');
  const {
    data,
    error,
    isFetching: isReading,
    refetch: readAgain,
  } = useQuery({
    queryKey: overviewLayoutKey(projectId),
    queryFn: () => act<OverviewLayoutDto>('get-overview-layout', [projectId]),
    enabled: online && inView,
  });
  if (data) return { state: 'ready', answer: data, isReading, readAgain };
  return error ? { state: 'error', message: failureText(error), isReading, readAgain } : { state: 'reading', isReading, readAgain };
}
