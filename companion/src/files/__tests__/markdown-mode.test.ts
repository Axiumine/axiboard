// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { describe, expect, it, jest } from '@jest/globals';

import { initialRaw, MARKDOWN_RAW_PREF, rememberRaw } from '../markdown-mode';

const mockPrefs: Record<string, unknown> = {};
jest.mock('@/store/prefs', () => ({
  loadPrefs: () => mockPrefs,
  savePrefs: (patch: Record<string, unknown>) => Object.assign(mockPrefs, patch),
}));

describe('Markdown, formatted or raw', () => {
  it('opens formatted when nothing is saved', () => {
    expect(initialRaw()).toBe(false);
  });

  it('keeps the last choice', () => {
    rememberRaw(true);
    expect(mockPrefs[MARKDOWN_RAW_PREF]).toBe(true);
    expect(initialRaw()).toBe(true);
    rememberRaw(false);
    expect(initialRaw()).toBe(false);
  });

  it('a search result opens raw', () => {
    expect(initialRaw(12)).toBe(true);
  });
});
