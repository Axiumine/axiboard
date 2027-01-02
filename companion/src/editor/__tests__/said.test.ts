// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { EditorState } from '@codemirror/state';
import { describe, expect, it } from '@jest/globals';

import { placeSaid } from '../../../scripts/editor-page/said';

const written = (doc: string, selection: { anchor: number; head?: number }, said: string, wasIn = true) => {
  const state = EditorState.create({ doc, selection });
  return state.update({ changes: placeSaid(state, said, wasIn) }).state.doc.toString();
};

describe('dictated words in the editor', () => {
  it('go in at the cursor, with the spaces they need', () => {
    expect(written('Buymilk', { anchor: 3 }, 'some')).toBe('Buy some milk');
    expect(written('Buy milk.', { anchor: 8 }, 'and bread')).toBe('Buy milk and bread.');
    expect(written('Buy ', { anchor: 4 }, 'milk')).toBe('Buy milk');
    expect(written('', { anchor: 0 }, 'Buy milk')).toBe('Buy milk');
  });

  it('take the place of what is selected', () => {
    expect(written('Buy milk now', { anchor: 4, head: 8 }, 'bread')).toBe('Buy bread now');
  });

  it('go at the end of a text nobody has been in', () => {
    expect(written('# Notes\n', { anchor: 0 }, 'Buy milk', false)).toBe('# Notes\nBuy milk');
  });
});
