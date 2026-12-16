// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { describe, expect, it, jest } from '@jest/globals';
import { StyleSheet, type TextStyle } from 'react-native';
import * as library from 'react-native-markdown-display';

import { pathCodeRule } from '../ChatMarkdown';

// Not drawn here: they need the animations and the connection, which are native.
jest.mock('../HScroll', () => ({ HScroll: jest.fn() }));
jest.mock('../OpenFile', () => ({ useFileKnown: jest.fn(), useOpenFile: jest.fn() }));

/** The library exports its styles, though its types do not say so. */
const { styles: libraryStyles } = library as unknown as { styles: { code_inline: TextStyle } };

/** The style `code` is drawn with, over the library's own, as the chat and the file viewer give them to the rule. */
function styleOf(content: string, openFile: ((path: string) => void) | null): TextStyle {
  const element = pathCodeRule(openFile)({ key: '1', content } as any, [], [], { code_inline: libraryStyles.code_inline } as any) as any;
  return StyleSheet.flatten(element.props.style);
}

describe('code in a line of Markdown', () => {
  // On a computer the app is a web page, where the library's padding and border are drawn over the lines around.
  it.each([
    ['a word', 'rekey', null],
    ['a word, where files open', 'rekey', () => {}],
    ['a file that opens', 'src/session-alerts.ts', () => {}],
  ])('%s is no taller than its text', (_name, content, openFile) => {
    const { padding, paddingVertical, paddingTop, paddingBottom, borderWidth } = styleOf(content, openFile);
    expect([paddingVertical ?? padding, paddingTop ?? 0, paddingBottom ?? 0, borderWidth]).toEqual([0, 0, 0, 0]);
  });
});
