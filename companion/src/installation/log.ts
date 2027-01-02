// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { useInfiniteQuery } from '@tanstack/react-query';

import { queryClient } from '@/remote/query';
import { request, useCapability, useConnection } from '@/store/connection';

// The log of the computer (remote-installation.ts), from its end back, a piece at a time.

const KEY = ['computer-log'];

export const useLogOffered = (): boolean => useCapability('read-computer-log');

export function useComputerLog() {
  const online = useConnection((s) => s.status.state === 'online');
  const isOffered = useLogOffered();
  const log = useInfiniteQuery({
    queryKey: KEY,
    queryFn: ({ pageParam }) => request('read-computer-log', pageParam === null ? [] : [pageParam]),
    initialPageParam: null as number | null,
    getNextPageParam: ({ from }) => (from > 0 ? from : undefined),
    enabled: online && isOffered,
    retry: false,
  });
  /** In the order they were written: the last piece read is the oldest. */
  const pieces = log.data?.pages.map(({ text, from }) => ({ text, from })).reverse();
  return { ...log, pieces };
}

/** Reads it again from its end: what was read before it may have moved. */
export const readLogAgain = (): void => void queryClient.resetQueries({ queryKey: KEY });
