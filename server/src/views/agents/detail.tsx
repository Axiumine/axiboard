// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A text to read before it is decided on: it scrolls, escape goes back to the list.
import type { ReactNode } from 'react';
import type { KeyBinding } from '../../ui/contract';
import { useKeys } from '../../ui/hooks';
import { MarkdownText, Message } from '../../ui/kit';

export interface DetailProps {
  readonly title: string;
  readonly text: string;
  readonly focused: boolean;
  /** Without it escape goes back from the page, as anywhere. */
  readonly close?: () => void;
  readonly keys?: readonly KeyBinding[];
}

export function Detail({ title, text, focused, close, keys = [] }: DetailProps): ReactNode {
  useKeys(focused, close ? [...keys, { key: 'escape', label: 'back', run: close }] : keys);
  return (
    <box flexDirection="column" flexGrow={1} flexShrink={1} flexBasis={0} minHeight={1}>
      <Message text={title} tone="accent" />
      <MarkdownText content={text} focused={focused} />
    </box>
  );
}
