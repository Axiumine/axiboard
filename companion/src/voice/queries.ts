// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { useQuery } from '@tanstack/react-query';

import type { VoiceNowDto } from '@axiboard/shared/remote/dto-voice';
import { queryClient } from '@/remote/query';
import { request, useCapability, useConnection } from '@/store/connection';

// The voice of the computer and its board (remote-voice.ts), to look at. They
// are read again at each voice-changed. A computer from before them offers no
// method for them: it is never asked, and nothing is shown.

const KEY = ['voice'];

export const useHasVoice = (): boolean => useCapability('get-voice');

export function useVoice(): VoiceNowDto | null {
  const online = useConnection((s) => s.status.state === 'online');
  const isOffered = useHasVoice();
  const { data } = useQuery({ queryKey: KEY, queryFn: () => request('get-voice'), enabled: online && isOffered });
  // What was read before the connection was lost may be over.
  return online && isOffered && data ? data : null;
}

/** For the plan that is shown, and no other; gives back why it was not done, or null. */
export async function endOrPause(method: 'pause-voice-plan' | 'stop-voice-plan', planId: string): Promise<string | null> {
  try {
    const { error } = await request(method, [planId]);
    return error;
  } catch (err) {
    return err instanceof Error ? err.message : String(err);
  } finally {
    void queryClient.invalidateQueries({ queryKey: KEY });
  }
}
