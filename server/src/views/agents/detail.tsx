// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A text to read before it is decided on: it scrolls, escape goes back to the list.
import type { ReactNode } from 'react';
import type { KeyBinding } from '../../ui/contract';
import { useKeys } from '../../ui/hooks';
import { MarkdownText, Message, plainText } from '../../ui/kit';

export interface DetailProps {
  readonly title: string;
  readonly text: string;
  readonly focused: boolean;
  /** Without it escape goes back from the page, as anywhere. */
  readonly close?: () => void;
  readonly keys?: readonly KeyBinding[];
  /** A line over the text that asks to be seen. */
  readonly note?: string | undefined;
}

export function Detail({ title, text, focused, close, keys = [], note }: DetailProps): ReactNode {
  useKeys(focused, close ? [...keys, { key: 'escape', label: 'back', run: close }] : keys);
  return (
    <box flexDirection="column" flexGrow={1} flexShrink={1} flexBasis={0} minHeight={1}>
      <Message text={plainText(title)} tone="accent" />
      {note ? <Message text={plainText(note)} tone="warning" /> : null}
      <MarkdownText content={plainText(text)} focused={focused} />
    </box>
  );
}
