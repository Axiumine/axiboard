// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// After the prefix: every key that can follow it, on as many lines as they need, over the bottom of the screen. It takes
// no room of the page, so no terminal changes size for it.
import { useTerminalDimensions } from '@opentui/react';
import type { ReactNode } from 'react';
import { wrapHints, type Hint } from './key-store';
import { useTheme } from './theme';

/** Each key and what it does, one after the other in a line of text. */
export function hintSpans(hints: readonly Hint[], keyColor: string): ReactNode {
  return hints.map((hint) => (
    <span key={hint.label}>
      {'  '}
      <span fg={keyColor}>{hint.keys}</span> {hint.label}
    </span>
  ));
}

export function WhichKey({ label, hints }: Readonly<{ label: string; hints: readonly Hint[] }>): ReactNode {
  const theme = useTheme();
  const { width } = useTerminalDimensions();
  const blank = ' '.repeat(Array.from(label).length);
  const lines = wrapHints(hints, width - blank.length);
  return (
    <box position="absolute" left={0} bottom={0} width="100%" zIndex={50} flexDirection="column" backgroundColor={theme.surface}>
      {lines.map((line, at) => (
        <box key={line.map((hint) => hint.label).join()} height={1} flexShrink={0} flexDirection="row">
          <text flexShrink={0} fg={theme.selectedText} bg={at ? theme.surface : theme.selected}>
            {at ? blank : label}
          </text>
          <text wrapMode="none" fg={theme.muted}>
            {hintSpans(line, theme.text)}
          </text>
        </box>
      ))}
    </box>
  );
}
