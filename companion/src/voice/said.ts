// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { useQuery } from '@tanstack/react-query';

import type { VoiceTurnDto } from '@axiboard/shared/remote/dto-voice';
import { queryClient } from '@/remote/query';
import { request, useCapability, useConnection } from '@/store/connection';

// What this device says to the voice of the computer (remote-voice-said.ts),
// and what came of it: of this device alone, in the memory of the computer. It is
// read again at each voice-changed, as the board is (queries.ts).

/** Under the board's key, which voice-changed reads again with all that is under it. */
const KEY = ['voice', 'said'];
const NONE: VoiceTurnDto[] = [];

export const useMaySay = (): boolean => useCapability('say-to-voice');

export function useSaid(): VoiceTurnDto[] {
  const online = useConnection((s) => s.status.state === 'online');
  const isOffered = useMaySay();
  const { data } = useQuery({ queryKey: KEY, queryFn: () => request('get-voice-turns'), enabled: online && isOffered });
  return online && isOffered && data ? data : NONE;
}

const wordsOf = (err: unknown): string => (err instanceof Error ? err.message : String(err));

/** Why it did not get there, or null. What comes of it is in the turns. */
export async function sayToVoice(text: string): Promise<string | null> {
  try {
    queryClient.setQueryData(KEY, await request('say-to-voice', [text]));
    return null;
  } catch (err) {
    return wordsOf(err);
  }
}

export async function pickLine(turn: number, place: number): Promise<string | null> {
  try {
    const { ok } = await request('pick-for-voice', [turn, place]);
    return ok ? null : 'This list is no longer open: say it again.';
  } catch (err) {
    return wordsOf(err);
  } finally {
    void queryClient.invalidateQueries({ queryKey: KEY });
  }
}

export async function stopVoice(): Promise<string | null> {
  try {
    await request('stop-voice-thinking');
    return null;
  } catch (err) {
    return wordsOf(err);
  }
}
