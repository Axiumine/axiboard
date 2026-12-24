// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { useQuery } from '@tanstack/react-query';

import { act } from '@/projects/queries';
import { useCapability } from '@/store/connection';

/** Whether the computer can write what is said to this device: it is new enough, and has its engine. Asked again as a chat opens. */
export function useDictationReady(): boolean {
  const isKnown = useCapability('get-dictation');
  const { data } = useQuery({ queryKey: ['dictation'], queryFn: () => act<{ isReady: boolean }>('get-dictation', []), enabled: isKnown, staleTime: 30_000 });
  return isKnown && data?.isReady === true;
}
