// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { describe, expect, it } from '@jest/globals';

import { buttonsRoom, headerKeys, overflowing } from '../header-fit';

const text = { isEditing: false, canFind: true, isText: true, hasPreview: false, hasPath: true, canShare: true };

/** The buttons in the header, and those in the menu, of a screen `width` points wide. */
function header(width: number, file = text) {
  const keys = headerKeys(file);
  const menu = overflowing(keys, buttonsRoom(width, { isInline: false, isEditing: file.isEditing }));
  return [keys.filter((key) => !menu.includes(key)), menu];
}

describe("an open file's header", () => {
  it('keeps the name its room on a phone, the less used buttons in the menu', () => {
    expect(header(385)).toEqual([
      ['find', 'edit'],
      ['size', 'ask', 'who', 'share', 'tools'],
    ]);
    expect(header(411)).toEqual([
      ['find', 'share', 'edit'],
      ['size', 'ask', 'who', 'tools'],
    ]);
    expect(header(320)).toEqual([['edit'], ['find', 'size', 'ask', 'who', 'share', 'tools']]);
  });

  it('keeps the switch of a Markdown file in sight before the search', () => {
    expect(header(385, { ...text, hasPreview: true })[0]).toEqual(['raw', 'edit']);
  });

  it('has them all where there is room, and no menu', () => {
    expect(header(700, { ...text, hasPreview: true })[1]).toEqual([]);
    expect(header(385, { ...text, isText: false, canFind: false })).toEqual([['who', 'share'], []]);
  });

  it('keeps Cancel, Undo and Save while editing on a phone', () => {
    expect(header(385, { ...text, isEditing: true })).toEqual([
      ['cancel', 'undo', 'save'],
      ['find', 'size', 'redo', 'tools'],
    ]);
  });
});
