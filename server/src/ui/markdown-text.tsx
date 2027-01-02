// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A Markdown document, drawn. Its words wrap at the window's width; code and tables alone go sideways. It is given as
// it is: what would change the screen is taken out here. A very long one is shown as plain text, all of it: every block
// of a drawn one is made, on screen or not.
import type { MarkdownBlockKind, MarkdownOptions, MarkdownRenderable } from '@opentui/core';
import { useMemo, useRef, type ReactNode } from 'react';
import { PlainWords } from './long-text';
import { sourceText } from './plain-text';
import { Scroll } from './scroll';
import { useRoom } from './sideways';
import { Message } from './state';
import { useSyntaxStyle } from './syntax';
import { useTheme } from './theme';

/** More characters than these, or more lines and table cells, are too much to draw. */
const MOST_CHARS = 100_000;
const MOST_PARTS = 2000;

export const tooMuchForMarkdown = (text: string): boolean => text.length > MOST_CHARS || text.split(/[\n|]/, MOST_PARTS + 1).length > MOST_PARTS;

/** A document too long to be drawn: its source, with a word that says so. */
export function AsWritten({ text }: Readonly<{ text: string }>): ReactNode {
  const theme = useTheme();
  return (
    <box flexDirection="column" flexShrink={0}>
      <Message text="Too long to draw as Markdown: it is shown as plain text." tone="warning" />
      <PlainWords text={text} color={theme.text} />
    </box>
  );
}

export interface MarkdownTextProps {
  readonly content: string;
  readonly focused: boolean;
  /** More of it is still coming, as an answer that is being written. */
  readonly streaming?: boolean | undefined;
  /** As part of something that scrolls already, such as a conversation: without a scroll box of its own. */
  readonly inline?: boolean | undefined;
}

/** What keeps its own width: it is reached by going sideways. */
const AS_WIDE_AS_IT_IS: ReadonlySet<MarkdownBlockKind> = new Set<MarkdownBlockKind>(['code', 'table']);

/** What is said of a document in a box that goes sideways: its blocks take the window's width, but code and tables. */
const keptTo = (maxWidth: number): Pick<MarkdownOptions, 'renderBlock' | 'tableOptions'> => ({
  renderBlock: (block, context) => {
    const made = context.defaultRender();
    if (made && !AS_WIDE_AS_IT_IS.has(block.kind)) made.maxWidth = maxWidth;
    return made;
  },
  // A table is not stretched to a long line of code beside it.
  tableOptions: { widthMode: 'content' },
});

function Drawn({ content, streaming }: Readonly<{ content: string; streaming: boolean }>): ReactNode {
  const theme = useTheme();
  const style = useSyntaxStyle();
  const node = useRef<MarkdownRenderable>(null);
  const { maxWidth } = useRoom(node);
  // Set anew, they draw every block again: only when the width is another.
  const kept = useMemo(() => (maxWidth === undefined ? {} : keptTo(maxWidth)), [maxWidth]);
  return <markdown ref={node} content={content} syntaxStyle={style} fg={theme.text} streaming={streaming} conceal {...kept} />;
}

export function MarkdownText({ content, focused, streaming = false, inline = false }: MarkdownTextProps): ReactNode {
  const shown = useMemo(() => sourceText(content), [content]);
  const document = tooMuchForMarkdown(shown) ? <AsWritten text={shown} /> : <Drawn content={shown} streaming={streaming} />;
  if (inline) return document;
  return (
    <Scroll focused={focused} follow={streaming}>
      {document}
    </Scroll>
  );
}
