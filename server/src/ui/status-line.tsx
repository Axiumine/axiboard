// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The last line: the keys that work now, and after the prefix what each next key does.
import type { ReactNode } from 'react';
import { hintsOf, keyLabel, type Hint, type KeyStore } from './key-store';
import { useStore } from './store';
import { useTheme } from './theme';
import type { Update } from './update';

export interface StatusLineProps {
  readonly keys: KeyStore;
  readonly prefixKey: string;
  /** The hints of the keys that follow the prefix, while it waits for one. */
  readonly after: readonly Hint[] | null;
  /** Where the keyboard is. */
  readonly area: string;
  readonly update: Update | null;
}

export function StatusLine({ keys, prefixKey, after, area, update }: StatusLineProps): ReactNode {
  const theme = useTheme();
  const hints = hintsOf(useStore(keys.shown));
  const shown = after ?? hints;
  return (
    <box height={1} flexShrink={0} flexDirection="row" backgroundColor={theme.surface}>
      <text flexShrink={0} fg={theme.selectedText} bg={theme.selected}>{` ${after ? keyLabel(prefixKey) : area} `}</text>
      <box flexGrow={1} flexShrink={1} flexBasis={0} overflow="hidden">
        <text wrapMode="none" truncate fg={theme.muted}>
          {shown.map((hint) => (
            <span key={hint.label}>
              {'  '}
              <span fg={theme.text}>{hint.keys}</span> {hint.label}
            </span>
          ))}
        </text>
      </box>
      {update ? (
        <box flexShrink={0} onMouseDown={update.show}>
          <text fg={theme.warning}>{` ↑ ${update.version} is out `}</text>
        </box>
      ) : null}
      <text flexShrink={0} fg={theme.muted}>{` ${keyLabel(prefixKey)} menu `}</text>
    </box>
  );
}
