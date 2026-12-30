// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { describe, expect, it } from '@jest/globals';

import { isLowWindow, layoutClass } from '../size';

describe('isLowWindow', () => {
  it('is a phone on its side, not one held upright', () => {
    expect(isLowWindow(411)).toBe(true);
    expect(isLowWindow(479)).toBe(true);
    expect(isLowWindow(480)).toBe(false);
    expect(isLowWindow(914)).toBe(false);
  });
});

describe('layoutClass', () => {
  it('is compact below 600', () => {
    expect(layoutClass(0)).toBe('compact');
    expect(layoutClass(599)).toBe('compact');
  });

  it('is medium from 600 to 743', () => {
    expect(layoutClass(600)).toBe('medium');
    expect(layoutClass(743)).toBe('medium');
  });

  it('is expanded from 744', () => {
    expect(layoutClass(744)).toBe('expanded');
    expect(layoutClass(1194)).toBe('expanded');
  });
});
