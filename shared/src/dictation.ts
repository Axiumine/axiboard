// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Dictation from a device: what its microphone hears goes to the computer a
// piece at a time, and comes back as text (remote-dictation.ts there). What
// both must agree on.

/** Samples per second: one channel, 16 bits each, the low byte first. */
const DICTATION_RATE = 16_000;
/** How long one dictation lasts at most. */
const DICTATION_MS = 120_000;
/** How much sound a device puts in a piece: a quarter of a second. */
const DICTATION_PIECE_SAMPLES = DICTATION_RATE / 4;

/** What was said. `isPartial`: the computer was too slow for some of it, which is not in the text. */
interface Dictated {
  text: string;
  isPartial: boolean;
}

export { DICTATION_MS, DICTATION_PIECE_SAMPLES, DICTATION_RATE };
export type { Dictated };
