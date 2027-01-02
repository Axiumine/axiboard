// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The text of a file, highlighted, with its line numbers. It is given as it is: what would change the screen is taken
// out here. A file of very many lines is shown as plain text, all of it.
import { pathToFiletype } from '@opentui/core';
import type { ReactNode } from 'react';
import { hasLines, PlainWords } from './long-text';
import { sourceText } from './plain-text';
import { Scroll } from './scroll';
import { Message } from './state';
import { useSyntaxStyle } from './syntax';
import { useTheme } from './theme';

export interface CodeTextProps {
  readonly content: string;
  /** The file's path, which says its language. */
  readonly path?: string | undefined;
  readonly focused: boolean;
  readonly lineNumbers?: boolean | undefined;
}

/** From this many lines on, each with its number and its colours is too much to draw. */
const MOST_LINES = 20_000;

function TooLong({ text, focused }: Readonly<{ text: string; focused: boolean }>): ReactNode {
  const theme = useTheme();
  return (
    <Scroll focused={focused} wrap>
      <Message text={`${MOST_LINES} lines or more: shown as plain text, without numbers or colours.`} tone="warning" />
      <PlainWords text={text} color={theme.text} wrap="char" />
    </Scroll>
  );
}

export function CodeText({ content, path, focused, lineNumbers = true }: CodeTextProps): ReactNode {
  const theme = useTheme();
  const style = useSyntaxStyle();
  const filetype = path ? pathToFiletype(path) : undefined;
  const shown = sourceText(content);
  if (hasLines(shown, MOST_LINES)) return <TooLong text={shown} focused={focused} />;
  const code = <code content={shown} syntaxStyle={style} {...(filetype ? { filetype } : {})} fg={theme.text} wrapMode="none" flexGrow={1} />;
  return (
    <Scroll focused={focused}>
      {lineNumbers ? (
        <line-number fg={theme.muted} paddingRight={1}>
          {code}
        </line-number>
      ) : (
        code
      )}
    </Scroll>
  );
}
