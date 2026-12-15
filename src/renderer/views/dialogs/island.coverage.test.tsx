// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The dialogs island of the page (island.ts): the call the entry keeps where the legacy scripts were. It has nothing
// to do at load, and says so by leaving the page as it is.
import { describe, expect, test } from 'vitest';
import { installDialogs } from './island';

describe('installDialogs', () => {
  test('changes nothing in the page and publishes no global name', () => {
    const before = document.body.innerHTML;
    const names = Object.keys(window);
    installDialogs();
    expect(document.body.innerHTML).toBe(before);
    expect(Object.keys(window)).toEqual(names);
  });
});
