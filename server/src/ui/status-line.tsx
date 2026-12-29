// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The last line: the keys that work now, and after the prefix what each next key does.
import { useTerminalDimensions } from '@opentui/react';
import type { ReactNode } from 'react';
import { fitHints, hintsOf, keyLabel, type Hint, type KeyStore } from './key-store';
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
  const { width } = useTerminalDimensions();
  const where = ` ${after ? keyLabel(prefixKey) : area} `;
  const news = update ? ` ↑ ${update.version} is out ` : '';
  const menu = ` ${keyLabel(prefixKey)} menu `;
  // A hint cut in the middle of a word tells no key: only whole ones show.
  const shown = fitHints(after ?? hints, width - where.length - news.length - menu.length);
  return (
    <box height={1} flexShrink={0} flexDirection="row" backgroundColor={theme.surface}>
      <text flexShrink={0} fg={theme.selectedText} bg={theme.selected}>
        {where}
      </text>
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
          <text fg={theme.warning}>{news}</text>
        </box>
      ) : null}
      <text flexShrink={0} fg={theme.muted}>
        {menu}
      </text>
    </box>
  );
}
