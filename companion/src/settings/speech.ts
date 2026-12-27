// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { useQuery } from '@tanstack/react-query';

import type { SpeechEngineDto } from '@axiboard/shared/remote/dto-speech';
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

/** '740 MB', '2.2 GB', as the computer writes them. */
export const sizeText = (bytes: number): string => (bytes < 1e9 ? `${Math.round(bytes / 1e6)} MB` : `${Number((bytes / 1e9).toFixed(1))} GB`);

/** Whether a download of it is on. */
export const isComing = ({ state }: SpeechEngineDto): boolean => state === 'waiting' || state === 'downloading' || state === 'checking';

/** Of a model that another app of the computer has: whose it is, and what is missing. */
function sharedText({ state, totalBytes, note }: SpeechEngineDto, { app, toDownload }: NonNullable<SpeechEngineDto['sharedBy']>): string {
  if (state !== 'ready' && state !== 'missing') return 'Getting the voice detector, which every engine needs…';
  const missing = toDownload > 0 ? `Only the voice detector is missing (${sizeText(toDownload)}): it comes when you press Use.` : '';
  return [`${sizeText(totalBytes)} on the computer, in the folder of ${app}. It is used from there, and nothing is copied.`, missing, note].filter(Boolean).join(' ');
}

/** Where an engine is, in the computer's words. */
export function stateText(engine: SpeechEngineDto): string {
  const { state, bytes, totalBytes, sharedBy } = engine;
  if (sharedBy) return sharedText(engine, sharedBy);
  switch (state) {
    case 'waiting':
      return 'Waiting…';
    case 'downloading':
      return `${sizeText(bytes)} of ${sizeText(totalBytes)}`;
    case 'checking':
      return 'Checking what came…';
    case 'partial':
      return `${sizeText(bytes)} of ${sizeText(totalBytes)} downloaded`;
    case 'ready':
      return `${sizeText(totalBytes)} on the computer’s disk`;
    default:
      return `${sizeText(totalBytes)} to download`;
  }
}

/** Why its last download stopped. */
export function stoppedText({ error }: SpeechEngineDto): string | null {
  if (!error) return null;
  const { needed, free, message } = error;
  if (needed === null || free === null) return message;
  return `There is not enough room on the computer’s disk: the download needs ${sizeText(needed)}, and ${sizeText(free)} are free.`;
}
