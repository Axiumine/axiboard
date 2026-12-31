// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The speech engines of the computer, as get-speech tells them (src/main/remote-speech.ts).

export interface SpeechEngineDto {
  id: string;
  name: string;
  /** 'partial': some of it is there, from a download that stopped. */
  state: 'missing' | 'partial' | 'waiting' | 'downloading' | 'checking' | 'ready';
  bytes: number;
  totalBytes: number;
  /** Why the last download stopped. `needed` and `free` are bytes, for a disk without enough room. */
  error: { code: string; message: string; needed: number | null; free: number | null } | null;
  /** It is another app's, and is used where that app keeps it (an earlier computer does not say so). `toDownload`: what is missing to use it, in bytes. */
  sharedBy?: { app: string; toDownload: number };
  /** What else to know before it is used. */
  note?: string;
  license: { name: string; url: string; credit: string; page: string };
  /** Made for a computer like this one. */
  isBest: boolean;
  /** The one for who chose none (an earlier computer does not say so). */
  isSuggested?: boolean;
  /** The one a dictation takes now. */
  isUsed: boolean;
}

/** `unavailable`: why the computer has no dictation. */
export interface SpeechEnginesDto {
  unavailable: string | null;
  engines: SpeechEngineDto[];
}
