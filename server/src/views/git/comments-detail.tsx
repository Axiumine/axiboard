// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Beside the list of comments: the one under the cursor with the code it is about, and the message as it will be, read to
// its end.
import type { Listed } from '@axiboard/shared/diff-comment-list';
import type { ReactNode } from 'react';
import { plainText, sourceText } from '../../ui/plain-text';
import { Scroll } from '../../ui/scroll';
import { useTheme } from '../../ui/theme';
import { quoteOf } from './comment-model';
import { marksOf, titleOf } from './comments-rows';
import type { CommentList } from './comments-state';

function Chosen({ one }: Readonly<{ one: Listed }>): ReactNode {
  const theme = useTheme();
  const { comment } = one;
  return (
    <box flexDirection="column" flexShrink={0} paddingBottom={1}>
      <text fg={theme.accent}>{[titleOf(one), marksOf(one)].filter(Boolean).join(' · ')}</text>
      <text fg={theme.muted}>{quoteOf(comment).join('\n')}</text>
      <text fg={theme.text}>{plainText(comment.draft ?? comment.text)}</text>
    </box>
  );
}

/** What goes, or why nothing can yet. */
function Message({ list }: Readonly<{ list: CommentList }>): ReactNode {
  const theme = useTheme();
  const { message, text, why } = list;
  if (message.error) return <text fg={theme.danger}>{plainText(message.error)}</text>;
  return <text fg={text ? theme.text : theme.muted}>{text ? sourceText(text) : why}</text>;
}

export function CommentDetail({ one, list, focused }: Readonly<{ one: Listed | undefined; list: CommentList; focused: boolean }>): ReactNode {
  const theme = useTheme();
  return (
    <Scroll focused={focused} wrap>
      <box flexDirection="column" flexShrink={0} paddingLeft={1}>
        {one ? <Chosen one={one} /> : null}
        <text fg={theme.muted}>The message</text>
        <Message list={list} />
      </box>
    </Scroll>
  );
}
