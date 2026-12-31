// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { describe, expect, it } from '@jest/globals';

import { tabGlyph } from '../tab-glyphs';

describe('the strip and the bar draw as the desktop', () => {
  it('has a drawing for what the icon font lacks', () => {
    expect(['needs', 'agents', 'roster', 'opened', 'index'].map((tab) => typeof tabGlyph(tab))).toEqual(['function', 'function', 'function', 'function', 'function']);
    expect(tabGlyph('projects')).toBeUndefined();
  });
});
