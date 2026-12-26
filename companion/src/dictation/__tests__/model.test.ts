// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { describe, expect, it } from '@jest/globals';
import { DICTATION_PIECE_SAMPLES } from '@axiboard/shared/dictation';

import { clockOf, insertSaid, levelOf, Pieces } from '../model';

const counted = (from: number, length: number) => Int16Array.from({ length }, (_, i) => from + i);

describe('the pieces', () => {
  it('hold every sample once and in order, whatever the microphone gives', () => {
    const pieces = new Pieces();
    const got = [1600, 1, 0, 9000, 1600].reduce<{ from: number; full: Int16Array[] }>(({ from, full }, length) => (
      { from: from + length, full: [...full, ...pieces.add(counted(from, length))] }), { from: 0, full: [] });
    expect(got.full.map(({ length }) => length)).toEqual([DICTATION_PIECE_SAMPLES, DICTATION_PIECE_SAMPLES, DICTATION_PIECE_SAMPLES]);
    const all = [...got.full, pieces.rest()].flatMap((piece) => [...piece]);
    expect(all).toEqual([...counted(0, got.from)]);
    expect(pieces.rest()).toHaveLength(0);
  });
});

describe('the level', () => {
  const tone = (loudness: number) => Int16Array.from({ length: 1600 }, (_, i) => Math.round(loudness * 32_767 * Math.sin(i / 5)));
  it('goes from nothing to all, and a voice is well in between', () => {
    expect(levelOf(new Int16Array(0))).toBe(0);
    expect(levelOf(new Int16Array(1600))).toBe(0);
    expect(levelOf(tone(1))).toBe(1);
    expect(levelOf(tone(0.05))).toBeGreaterThan(0.3);
    expect(levelOf(tone(0.05))).toBeLessThan(0.7);
  });
});

it('the time is minutes and seconds', () => {
  expect([0, 7_900, 60_000, 119_999].map(clockOf)).toEqual(['0:00', '0:07', '1:00', '1:59']);
});

describe('what was said', () => {
  const put = (text: string, said: string) => {
    const at = text.indexOf('|');
    const { text: next, cursor } = insertSaid(text.replace('|', ''), at, said);
    return `${next.slice(0, cursor)}|${next.slice(cursor)}`;
  };
  it('goes where the cursor is, and nothing that was there goes', () => {
    expect(put('|', 'Ciao.')).toBe('Ciao.|');
    expect(put('Fix this|', 'and that.')).toBe('Fix this and that.|');
    expect(put('Fix this |', 'and that.')).toBe('Fix this and that.|');
    expect(put('Fix |the tests', 'all')).toBe('Fix all |the tests');
    expect(put('Fix the| tests', 'slow')).toBe('Fix the slow| tests');
    expect(put('|Then stop.', 'Fix it.')).toBe('Fix it. |Then stop.');
    expect(put('Run it|, then stop', 'twice')).toBe('Run it twice|, then stop');
    expect(put('Read (|) first', 'the guide')).toBe('Read (the guide|) first');
    expect(put('One\n|', 'Two')).toBe('One\nTwo|');
  });
});
