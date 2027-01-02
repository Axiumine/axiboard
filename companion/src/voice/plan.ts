// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { useQuery } from '@tanstack/react-query';

import type { VoicePlanRemoteAct, VoiceWholeBoard, VoiceWholePlan } from '@axiboard/shared/remote/dto-voice-plan';
import { queryClient } from '@/remote/query';
import { request, useCapability, useConnection } from '@/store/connection';

// The whole board of the voice (remote-voice-plan.ts): all of the plan to read,
// its yes and its buttons. An older computer has none of it, and its plan is
// looked at with queries.ts.

/** Under the board's key, which voice-changed reads again with all that is under it. */
const KEY = ['voice', 'plan'];

export const useHasPlan = (): boolean => useCapability('get-voice-board');

export function useWholeBoard(): VoiceWholeBoard | null {
  const online = useConnection((s) => s.status.state === 'online');
  const isOffered = useHasPlan();
  const { data } = useQuery({ queryKey: KEY, queryFn: () => request('get-voice-board'), enabled: online && isOffered });
  return online && isOffered && data ? data : null;
}

async function answered(asking: Promise<{ error: string | null }>): Promise<string | null> {
  try {
    return (await asking).error;
  } catch (err) {
    return err instanceof Error ? err.message : String(err);
  } finally {
    void queryClient.invalidateQueries({ queryKey: ['voice'] });
  }
}

/** The text that is shown, and no other; gives back why it did not count, or null. */
export const approvePlan = ({ id, revision, hash }: VoiceWholePlan, mode: 'do-it' | 'guide'): Promise<string | null> => answered(request('approve-voice-plan', [{ id, revision, hash }, mode]));

export const actOnPlan = (act: VoicePlanRemoteAct): Promise<string | null> => answered(request('act-on-voice-plan', [act]));
