// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The colours of highlighted code and Markdown, from the theme.
import { SyntaxStyle, type StyleDefinitionInput } from '@opentui/core';
import { useRenderer } from '@opentui/react';
import { useTheme, type SyntaxName, type Theme } from './theme';

/** The style of each tree-sitter capture; a name with dots falls back on the one before the dot. */
export function syntaxStyles(theme: Theme): Record<string, StyleDefinitionInput> {
  const of = (name: SyntaxName): string => theme.syntax[name];
  return {
    default: { fg: theme.text },
    keyword: { fg: of('keyword') },
    string: { fg: of('string') },
    comment: { fg: of('comment'), italic: true },
    number: { fg: of('number') },
    boolean: { fg: of('constant') },
    constant: { fg: of('constant') },
    function: { fg: of('function') },
    type: { fg: of('type') },
    variable: { fg: of('variable') },
    property: { fg: of('variable') },
    operator: { fg: theme.text },
    punctuation: { fg: theme.muted },
    conceal: { fg: theme.muted },
    'markup.heading': { fg: theme.accent, bold: true },
    'markup.strong': { bold: true },
    'markup.italic': { italic: true },
    'markup.strikethrough': { strikethrough: true },
    'markup.raw': { fg: of('string') },
    'markup.link': { fg: theme.info, underline: true },
    'markup.list': { fg: theme.accent },
    'markup.quote': { fg: theme.muted, italic: true },
    // The other cursors of the editor, where several write at once.
    cursor: { fg: theme.selectedText, bg: theme.selected },
  };
}

type Owner = ReturnType<typeof useRenderer>['nativeScene'];
const made = new WeakMap<Owner, Map<Theme, SyntaxStyle>>();

/** The syntax style of the theme, one for each renderer and theme: it lives as long as the renderer. */
export function useSyntaxStyle(): SyntaxStyle {
  const owner = useRenderer().nativeScene;
  const theme = useTheme();
  let styles = made.get(owner);
  if (!styles) {
    styles = new Map();
    made.set(owner, styles);
  }
  let style = styles.get(theme);
  if (!style) {
    style = SyntaxStyle.fromStyles(syntaxStyles(theme), owner);
    styles.set(theme, style);
  }
  return style;
}
