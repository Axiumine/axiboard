// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The find bar of a terminal, over its top right corner as the desktop's, with its words, its options and its buttons.
// While the current match is on the first row it stands at the bottom instead, so that the match is in sight.
import { useEffect, useRef, type ReactNode } from 'react';
import type { KeyBinding } from '../../ui/contract';
import { useEngineEvent, useHoldsEscape, useKeys } from '../../ui/hooks';
import { TextField } from '../../ui/text-field';
import { useTheme } from '../../ui/theme';
import type { TerminalFind } from './find-state';

const TOGGLES = [
  { key: 'alt+c', option: 'matchCase', label: 'Aa' },
  { key: 'alt+w', option: 'wholeWord', label: 'word' },
  { key: 'alt+r', option: 'isRegex', label: '.*' },
] as const;

/** The left of the line stays in sight. */
const WIDTH = 60;

/** So long after the program's last words the count is read again. */
export const REFRESH_MS = 200;

interface FindLineProps {
  readonly sessionId: string;
  readonly find: TerminalFind;
  readonly focused: boolean;
  /** How many times the find was asked for: each time what is written is selected, as in the desktop's bar. */
  readonly opened: number;
  /** The mouse was pressed on the bar: it has the keys again. */
  readonly take: () => void;
  readonly close: () => void;
  /** One page up or down, with the bar open. */
  readonly page: (direction: 1 | -1) => void;
}

function keysOf({ find, close, page }: FindLineProps): KeyBinding[] {
  const next = (): void => find.step(1);
  const previous = (): void => find.step(-1);
  return [
    { key: 'return', label: 'next', run: next },
    { key: 'f3', run: next },
    { key: 'ctrl+r', label: 'previous', run: previous },
    // A terminal says shift only where it speaks the kitty protocol.
    { key: 'shift+return', run: previous },
    { key: 'shift+f3', run: previous },
    { key: 'up', label: 'history', run: () => find.browse(-1) },
    { key: 'down', label: 'history', run: () => find.browse(1) },
    { key: 'pageup', label: 'scroll', run: () => page(-1) },
    { key: 'pagedown', label: 'scroll', run: () => page(1) },
    { key: 'escape', label: 'close', run: close },
    ...TOGGLES.map(({ key, option }) => ({ key, run: () => find.change({ [option]: !find.options[option] }) })),
  ];
}

/** The count follows what the program writes, a moment after it stops. */
function useRefresh(sessionId: string, refresh: () => void): void {
  const timer = useRef<NodeJS.Timeout | undefined>(undefined);
  const latest = useRef(refresh);
  latest.current = refresh;
  useEffect(() => () => clearTimeout(timer.current), []);
  useEngineEvent(({ event, args }) => {
    if (event !== 'terminal-data' || args[0] !== sessionId) return;
    clearTimeout(timer.current);
    timer.current = setTimeout(() => latest.current(), REFRESH_MS);
  });
}

/** The previous match, the next one and the close button, for the mouse. */
function Buttons({ find, close }: Readonly<Pick<FindLineProps, 'find' | 'close'>>): ReactNode {
  const theme = useTheme();
  const buttons = [
    { label: '↑', run: () => find.step(-1) },
    { label: '↓', run: () => find.step(1) },
    { label: '✕', run: close },
  ];
  return buttons.map(({ label, run }) => (
    <text key={label} flexShrink={0} fg={theme.muted} onMouseDown={run}>
      {` ${label}`}
    </text>
  ));
}

export function FindLine(props: FindLineProps): ReactNode {
  const { sessionId, find, focused, take, close } = props;
  const theme = useTheme();
  useKeys(focused, keysOf(props));
  useHoldsEscape(focused);
  useRefresh(sessionId, find.refresh);
  return (
    <box position="absolute" top={find.atTop ? 'auto' : 0} bottom={find.atTop ? 0 : 'auto'} right={0} width={WIDTH} maxWidth="100%" height={1} zIndex={30} flexDirection="row" backgroundColor={theme.raised} onMouseDown={take}>
      <text fg={theme.muted} flexShrink={0}>
        {' Find '}
      </text>
      <TextField value={find.options.query} onChange={(query) => find.change({ query })} focused={focused} placeholder="Find in terminal" selected={props.opened} />
      <text fg={find.error === null ? theme.muted : theme.danger} flexShrink={0}>{` ${find.count} `}</text>
      {TOGGLES.map(({ option, label }) => (
        <text key={option} flexShrink={0} fg={find.options[option] ? theme.accent : theme.muted} onMouseDown={() => find.change({ [option]: !find.options[option] })}>
          {find.options[option] ? `[${label}]` : ` ${label} `}
        </text>
      ))}
      <Buttons find={find} close={close} />
    </box>
  );
}
