// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { useQuery } from '@tanstack/react-query';

import { queryClient } from '@/remote/query';
import { request, useCapability, useConnection } from '@/store/connection';

// Voice › Engine: the speech engines of the computer (remote-speech.ts), which
// downloads and keeps them. They are read again at each speech-changed.

const KEY = ['speech'];

export type EngineMethod = 'download-speech-engine' | 'cancel-speech-download' | 'use-speech-engine' | 'delete-speech-engine';

export function useSpeechEngines() {
  const online = useConnection((s) => s.status.state === 'online');
  const isKnown = useCapability('get-speech');
  return useQuery({ queryKey: KEY, queryFn: () => request('get-speech'), enabled: online && isKnown });
}

/** Asks the computer; gives back why it was not done, or null. */
export async function askEngine(method: EngineMethod, id: string): Promise<string | null> {
  try {
    const { error } = await request(method, [id]);
    return error;
  } catch (err) {
    return err instanceof Error ? err.message : String(err);
  } finally {
    void queryClient.invalidateQueries({ queryKey: KEY });
  }
}
