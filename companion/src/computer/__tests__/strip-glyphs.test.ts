// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { describe, expect, it } from '@jest/globals';

import { stripGlyph } from '../strip-glyphs';

describe('the strip draws as the desktop', () => {
  it('has a drawing for Agents, Files and Terminals alone', () => {
    expect(['agents', 'opened', 'index'].map((tab) => typeof stripGlyph(tab))).toEqual(['function', 'function', 'function']);
    expect(stripGlyph('projects')).toBeUndefined();
  });
});
