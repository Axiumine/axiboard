// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The text of a file, highlighted, with its line numbers. It is given as it is: what would change the screen is taken
// out here.
import { pathToFiletype } from '@opentui/core';
import type { ReactNode } from 'react';
import { sourceText } from './plain-text';
import { Scroll } from './scroll';
import { useSyntaxStyle } from './syntax';
import { useTheme } from './theme';

export interface CodeTextProps {
  readonly content: string;
  /** The file's path, which says its language. */
  readonly path?: string | undefined;
  readonly focused: boolean;
  readonly lineNumbers?: boolean | undefined;
}

export function CodeText({ content, path, focused, lineNumbers = true }: CodeTextProps): ReactNode {
  const theme = useTheme();
  const style = useSyntaxStyle();
  const filetype = path ? pathToFiletype(path) : undefined;
  const code = <code content={sourceText(content)} syntaxStyle={style} {...(filetype ? { filetype } : {})} fg={theme.text} wrapMode="none" flexGrow={1} />;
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
