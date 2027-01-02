// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The output of a program: plain lines, kept to their end while more come.
import type { ReactNode } from 'react';
import { outputText } from './plain-text';
import { Scroll } from './scroll';
import { Message } from './state';
import { useTheme } from './theme';

/** The lines a log keeps on screen: the earlier ones are cut. */
export const LOG_LINES = 2000;

export interface LogTextProps {
  readonly text: string;
  readonly focused: boolean;
  readonly empty?: string | undefined;
}

export function LogText({ text, focused, empty = 'No output yet' }: LogTextProps): ReactNode {
  const theme = useTheme();
  const lines = outputText(text).split('\n');
  const cut = lines.length - LOG_LINES;
  const shown = cut > 0 ? [`… ${cut} earlier lines`, ...lines.slice(cut)] : lines;
  if (!text) return <Message text={empty} />;
  return (
    <Scroll focused={focused} follow>
      <text fg={theme.text} flexShrink={0}>
        {shown.join('\n')}
      </text>
    </Scroll>
  );
}
