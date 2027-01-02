// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The field a comment is written in, under its lines. What is written is kept at every key; ctrl+s adds it (the desktop's
// Cmd/Ctrl+Enter, which a terminal does not tell apart from Enter), escape cancels.
import { COMMENT_MAX } from '@axiboard/shared/diff-comments';
import { useState, type ReactNode } from 'react';
import { useHoldsEscape, useKeys } from '../../ui/hooks';
import { Message } from '../../ui/state';
import { TextField } from '../../ui/text-field';

export interface CommentFieldProps {
  readonly title: string;
  readonly value: string;
  /** "Add Comment", or "Save Comment" for one that was added before. */
  readonly add: string;
  readonly onChange: (text: string) => void;
  readonly onAdd: () => void;
  readonly onCancel: () => void;
  readonly focused: boolean;
}

export function CommentField({ title, value, add, onChange, onAdd, onCancel, focused }: CommentFieldProps): ReactNode {
  useHoldsEscape(focused);
  // A field takes no more than a comment holds: drawn anew, it shows what is kept and not what was pasted past it.
  const [cuts, setCuts] = useState(0);
  const write = (text: string): void => {
    if (text.length > COMMENT_MAX) setCuts((was) => was + 1);
    onChange(text.slice(0, COMMENT_MAX));
  };
  useKeys(focused, [
    { key: 'ctrl+s', label: add.toLowerCase(), lead: true, run: onAdd },
    { key: 'escape', label: 'cancel', run: onCancel },
  ]);
  return (
    <box flexDirection="column" flexShrink={0}>
      <Message text={title} tone="accent" />
      <box flexDirection="row" flexShrink={0} paddingLeft={1} paddingRight={1}>
        <TextField key={cuts} value={value} onChange={write} focused={focused} multiline placeholder="What should change here?" />
      </box>
      {value.length >= COMMENT_MAX ? <Message text={`A comment holds ${COMMENT_MAX.toLocaleString('en-US')} characters at most.`} tone="warning" /> : null}
      <Message text={`ctrl+s ${add} · esc Cancel`} />
    </box>
  );
}
