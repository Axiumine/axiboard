// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A text to read before it is decided on: it scrolls, escape goes back to the list.
import type { ReactNode } from 'react';
import type { KeyBinding } from '../../ui/contract';
import { useKeys } from '../../ui/hooks';
import { MarkdownText, Message } from '../../ui/kit';
import { Prepared, type Yes } from '../../ui/prepared';

export interface DetailProps {
  readonly title: string;
  readonly text: string;
  readonly focused: boolean;
  /** Without it escape goes back from the page, as anywhere. */
  readonly close?: () => void;
  readonly keys?: readonly KeyBinding[];
  /** The accept that waits for Enter. */
  readonly prepared?: Yes;
}

export function Detail({ title, text, focused, close, keys = [], prepared }: DetailProps): ReactNode {
  useKeys(focused, close ? [...keys, { key: 'escape', label: 'back', run: close }] : keys);
  return (
    <box flexDirection="column" flexGrow={1} flexShrink={1} flexBasis={0} minHeight={1}>
      <Message text={title} tone="accent" />
      {prepared ? <Prepared yes={prepared} /> : null}
      <MarkdownText content={text} focused={focused} />
    </box>
  );
}
