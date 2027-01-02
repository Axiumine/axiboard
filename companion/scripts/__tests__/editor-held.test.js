/** @jest-environment node */
// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A file with Windows or old Mac line ends that nobody touched is not an edited one (scripts/editor-page/held.ts).
import { held } from '../editor-page/held';

const asTyped = held('a\nb\n');

test('the line ends of a file make no difference to the editor', () => {
  for (const text of ['a\r\nb\r\n', 'a\rb\r', 'a\r\nb\n']) {
    expect(held(text).eq(asTyped)).toBe(true);
    // What the editor gives back, and what a save then compares with.
    expect(held(text).toString()).toBe('a\nb\n');
  }
});

test('a line changed, added or taken away does, and so does a byte order mark', () => {
  for (const text of ['a\r\nB\r\n', 'a\r\nb\r\nc\r\n', 'a\r\nb', '\uFEFFa\r\nb\r\n', '']) expect(held(text).eq(asTyped)).toBe(false);
  expect(held('').toString()).toBe('');
});
