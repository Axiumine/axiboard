// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { DICTATION_PIECE_SAMPLES } from '@axiboard/shared/dictation';

// Dictation in the chat's field: the sound of the microphone in pieces for the
// computer, how loud it is, and where the text goes.

/** The system does not let the app use the microphone: only its settings change that. */
export class MicrophoneRefused extends Error {}

/** What an open microphone tells: 16 kHz, one channel, 16 bits. `onEnded`: it stopped by itself (another app took it, it was unplugged). */
export interface MicrophoneListener {
  onSound: (sound: Int16Array) => void;
  onEnded: () => void;
}

/** Puts what the microphone gives, whatever its length, in pieces of a quarter of a second. */
export class Pieces {
  private readonly piece = new Int16Array(DICTATION_PIECE_SAMPLES);
  private length = 0;

  /** The pieces that `sound` fills. */
  add(sound: Int16Array): Int16Array[] {
    const full: Int16Array[] = [];
    for (let from = 0; from < sound.length;) {
      const some = sound.subarray(from, from + this.piece.length - this.length);
      this.piece.set(some, this.length);
      this.length += some.length;
      from += some.length;
      if (this.length === this.piece.length) full.push(this.rest());
    }
    return full;
  }

  /** What is left, shorter than a piece. */
  rest(): Int16Array {
    const rest = this.piece.slice(0, this.length);
    this.length = 0;
    return rest;
  }
}

const LARGEST = 32_768;
/** From a quiet room to a voice near the phone, in decibels under the loudest there is. */
const QUIET = -55;
const LOUD = -12;

/** How loud a sound is, from 0 to 1, as the ear hears it. */
export function levelOf(sound: Int16Array): number {
  if (!sound.length) return 0;
  let sum = 0;
  for (const sample of sound) sum += (sample / LARGEST) ** 2;
  const decibels = 10 * Math.log10(sum / sound.length);
  return Math.min(1, Math.max(0, (decibels - QUIET) / (LOUD - QUIET)));
}

/** 0:07, 1:42. */
export function clockOf(ms: number): string {
  const seconds = Math.floor(ms / 1000);
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
}

/** `said` put in `text` at `cursor`, a space on each side that needs one; nothing of `text` goes. And where the cursor is then. */
export function insertSaid(text: string, cursor: number, said: string): { text: string; cursor: number } {
  const before = text.slice(0, cursor);
  const after = text.slice(cursor);
  const added = `${before && !/[\s([{"'«“‘]$/.test(before) ? ' ' : ''}${said}${after && !/^[\s.,;:!?)\]}"'»”’]/.test(after) ? ' ' : ''}`;
  return { text: before + added + after, cursor: before.length + added.length };
}

/**
 * Where the cursor is once the app itself puts `after` in place of `before`, which no field tells everywhere: where it was
 * in what is still there after it (a command put in front), or at the end. Never in the middle of a word it was not in.
 */
export function cursorAfter(before: string, cursor: number, after: string): number {
  const rest = before.slice(cursor);
  return after.endsWith(rest) ? after.length - rest.length : after.length;
}
