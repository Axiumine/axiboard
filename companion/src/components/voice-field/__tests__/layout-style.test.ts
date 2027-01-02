// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { describe, expect, it } from '@jest/globals';

import { partStyle } from '../layout-style';

describe('the style of a field in two views', () => {
  it('leaves the look to the text, and its place among the others to the view around it', () => {
    expect(partStyle([{ flex: 1, color: 'red', paddingHorizontal: 6 }, null, { marginTop: 4, minHeight: 40, width: 80 }])).toEqual({ place: { flex: 1, marginTop: 4, width: 80 }, look: { color: 'red', paddingHorizontal: 6, minHeight: 40 } });
  });

  it('takes a field with no style', () => {
    expect(partStyle(undefined)).toEqual({ place: {}, look: {} });
  });
});
