// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The last line: the keys that work now, and after the prefix what each next key does. Where they do not all fit, '…'
// opens the whole list (key-list.ts).
import { useTerminalDimensions } from '@opentui/react';
import type { ReactNode } from 'react';
import { fitStatus, hintsOf, keyLabel, type Hint, type KeyStore } from './key-store';
import { useStore } from './store';
import { useTheme } from './theme';
import type { Update } from './update';
import { useChips } from './waiting';
import { WhichKey } from './which-key';

export interface StatusLineProps {
  readonly keys: KeyStore;
  readonly prefixKey: string;
  /** The hints of the keys that follow the prefix, while it waits for one. */
  readonly after: readonly Hint[] | null;
  /** Where the keyboard is. */
  readonly area: string;
  readonly update: Update | null;
  /** A click on the '…' of the keys there is no room for. */
  readonly onMore?: (() => void) | undefined;
}

/** The keys that fit, and '…' for the rest. */
function Keys({ shown, onMore }: Readonly<{ shown: readonly Hint[]; onMore: (() => void) | undefined }>): ReactNode {
  const theme = useTheme();
  const cut = shown.at(-1)?.keys === '…';
  return (
    <box flexGrow={1} flexShrink={1} flexBasis={0} flexDirection="row" overflow="hidden">
      <text flexShrink={1} wrapMode="none" truncate fg={theme.muted}>
        {(cut ? shown.slice(0, -1) : shown).map((hint) => (
          <span key={hint.label}>
            {'  '}
            <span fg={theme.text}>{hint.keys}</span> {hint.label}
          </span>
        ))}
      </text>
      {cut ? (
        <box flexShrink={0} onMouseDown={onMore}>
          <text fg={theme.text}>{'  …'}</text>
        </box>
      ) : null}
    </box>
  );
}

export function StatusLine({ keys, prefixKey, after, area, update, onMore }: StatusLineProps): ReactNode {
  const theme = useTheme();
  const hints = hintsOf(useStore(keys.shown));
  const { width } = useTerminalDimensions();
  const where = ` ${after ? keyLabel(prefixKey) : area} `;
  const news = update ? ` ↑ ${update.version} is out ` : '';
  const menu = ` ${keyLabel(prefixKey)} menu `;
  const chips = useChips();
  const taken = chips.reduce((sum, [, chip]) => sum + chip.text.length + 2, 0);
  // A hint cut in the middle of a word tells no key: only whole ones show.
  const shown = fitStatus(hints, width - where.length - news.length - menu.length - taken);
  const row = (
    <box height={1} flexShrink={0} flexDirection="row" backgroundColor={theme.surface}>
      <text flexShrink={0} fg={theme.selectedText} bg={theme.selected}>
        {where}
      </text>
      <Keys shown={shown} onMore={onMore} />
      {chips.map(([id, chip]) => (
        <box key={id} flexShrink={0} onMouseDown={chip.press}>
          <text fg={theme.warning}>{` ${chip.text} `}</text>
        </box>
      ))}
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
  return (
    <>
      {row}
      {after ? <WhichKey label={where} hints={after} /> : null}
    </>
  );
}
