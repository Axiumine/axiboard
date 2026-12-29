// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A row of tabs. When they do not all fit, it shows the ones around the active one.
import type { BoxRenderable } from '@opentui/core';
import { useRef, useState, type ReactNode } from 'react';
import { useKeys } from './hooks';
import { useTheme } from './theme';
import { within } from './cursor';

export interface Tab {
  readonly id: string;
  readonly title: string;
}

/** The first and last tab that show: the active one and as many around it as `room` takes. */
export function tabWindow(widths: readonly number[], active: number, room: number): { from: number; to: number } {
  let from = within(active, widths.length);
  let to = from;
  let used = widths[from] ?? 0;
  for (;;) {
    const after = widths[to + 1];
    const before = widths[from - 1];
    if (after !== undefined && used + after <= room) {
      used += after;
      to += 1;
    } else if (before !== undefined && used + before <= room) {
      used += before;
      from -= 1;
    } else return { from, to };
  }
}

export interface TabsProps {
  readonly tabs: readonly Tab[];
  readonly active: string;
  readonly onChange: (id: string) => void;
  /** With the keyboard, the arrows left and right change tab. */
  readonly focused?: boolean | undefined;
}

export function Tabs({ tabs, active, onChange, focused = false }: TabsProps): ReactNode {
  const theme = useTheme();
  const box = useRef<BoxRenderable>(null);
  const [room, setRoom] = useState(200);
  const at = Math.max(
    0,
    tabs.findIndex((tab) => tab.id === active),
  );
  const step = (by: number): void => {
    const next = tabs[(at + by + tabs.length) % tabs.length];
    if (next) onChange(next.id);
  };
  useKeys(focused, [
    { key: 'left', label: 'tab', run: () => step(-1) },
    { key: 'right', label: 'tab', run: () => step(1) },
  ]);
  const { from, to } = tabWindow(
    tabs.map((tab) => tab.title.length + 2),
    at,
    room - 4,
  );
  const measure = (): void => {
    if (box.current) setRoom(box.current.width);
  };
  return (
    <box ref={box} height={1} flexShrink={0} flexDirection="row" overflow="hidden" backgroundColor={theme.surface} onSizeChange={measure}>
      {from > 0 ? (
        <text flexShrink={0} fg={theme.muted} onMouseDown={() => step(-1)}>
          {'‹ '}
        </text>
      ) : (
        <text flexShrink={0}>{'  '}</text>
      )}
      {tabs.slice(from, to + 1).map((tab) => (
        <box key={tab.id} flexShrink={0} paddingLeft={1} paddingRight={1} backgroundColor={tab.id === active ? theme.selected : 'transparent'} onMouseDown={() => onChange(tab.id)}>
          <text fg={tab.id === active ? theme.selectedText : theme.muted}>{tab.id === active ? <b>{tab.title}</b> : tab.title}</text>
        </box>
      ))}
      {to < tabs.length - 1 ? (
        <text flexShrink={0} fg={theme.muted} onMouseDown={() => step(1)}>
          {' ›'}
        </text>
      ) : null}
    </box>
  );
}
