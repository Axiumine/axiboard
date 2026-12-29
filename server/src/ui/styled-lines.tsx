// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Lines of text, each with what it means: what a page that is only read is made of.
import type { ReactNode } from 'react';
import { useTheme } from './theme';
import { colorOf, type Tone } from './tone';

export interface Line {
  readonly text: string;
  readonly tone?: Tone | undefined;
  readonly strong?: boolean | undefined;
}

export function StyledLines({ lines }: { readonly lines: readonly Line[] }): ReactNode {
  const theme = useTheme();
  return lines.map((line, at) => (
    // The lines of a page have no identity of their own: their place is what they are.
    <text key={at} flexShrink={0} wrapMode="word" fg={colorOf(theme, line.tone)}>
      {line.strong ? <b>{line.text || ' '}</b> : line.text || ' '}
    </text>
  ));
}
