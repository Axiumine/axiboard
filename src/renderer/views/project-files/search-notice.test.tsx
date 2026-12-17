// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { describe, expect, test } from 'vitest';
import { replaceNotice } from './search-notice';

describe('the line shown after a replace', () => {
  test('counts occurrences and files, one or several', () => {
    expect(replaceNotice({ replaced: 1, files: 1 })).toBe('Replaced 1 occurrence in 1 file.');
    expect(replaceNotice({ replaced: 4, files: 2 })).toBe('Replaced 4 occurrences in 2 files.');
    expect(replaceNotice({ replaced: 0, files: 0, skipped: [] })).toBe('Replaced 0 occurrences in 0 files.');
  });

  test('names the first three files left alone, and why', () => {
    const skipped = ['a', 'b', 'c', 'd'].map((path) => ({ path, reason: 'changed' }));
    expect(replaceNotice({ replaced: 1, files: 1, skipped })).toBe('Replaced 1 occurrence in 1 file. 4 skipped (a: changed; b: changed; c: changed).');
  });

  test('says that it stopped before the end, and runs on to what was left alone', () => {
    expect(replaceNotice({ replaced: 4, files: 2, timedOut: true, skipped: [{ path: 'a', reason: 'binary' }] }))
      .toBe('Replaced 4 occurrences in 2 files. It took too long and stopped before the end: run it again for the rest. 1 skipped (a: binary).');
  });

  test('says that the file it was writing when it stopped may not have been written', () => {
    expect(replaceNotice({ replaced: 4, files: 2, timedOut: true, lastFileUnsure: true }))
      .toBe('Replaced 4 occurrences in 2 files. It took too long and stopped before the end: run it again for the rest. The file it was writing when it stopped may not have been written.');
  });
});
