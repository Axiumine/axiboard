// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { describe, expect, it } from '@jest/globals';

import { pickedTime, timeText } from '../picked-time';

describe('a time written in a field', () => {
  it('reads what it writes', () => {
    const date = new Date(2027, 0, 9, 7, 5);
    expect(timeText(date)).toBe('2027-01-09 07:05');
    expect(pickedTime(timeText(date))).toEqual(date);
    expect(pickedTime(' 2027-1-9T7:05 ')).toEqual(date);
  });

  it('is none for a day or an hour that is not there', () => {
    for (const text of ['', 'tomorrow', '2027-01-09', '2027-02-30 10:00', '2027-13-01 10:00', '2027-01-09 24:00', '2027-01-09 10:60']) expect(pickedTime(text)).toBeNull();
  });
});
