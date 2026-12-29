// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A Markdown document, drawn.
import type { ReactNode } from 'react';
import { Scroll } from './scroll';
import { useSyntaxStyle } from './syntax';
import { useTheme } from './theme';

export interface MarkdownTextProps {
  readonly content: string;
  readonly focused: boolean;
  /** More of it is still coming, as an answer that is being written. */
  readonly streaming?: boolean | undefined;
  /** As part of something that scrolls already, such as a conversation: without a scroll box of its own. */
  readonly inline?: boolean | undefined;
}

export function MarkdownText({ content, focused, streaming = false, inline = false }: MarkdownTextProps): ReactNode {
  const theme = useTheme();
  const style = useSyntaxStyle();
  const document = <markdown content={content} syntaxStyle={style} fg={theme.text} streaming={streaming} conceal />;
  if (inline) return document;
  return (
    <Scroll focused={focused} follow={streaming}>
      {document}
    </Scroll>
  );
}
