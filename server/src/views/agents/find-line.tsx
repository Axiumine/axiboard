// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The search over the lists of agents: "/" opens it, enter keeps what was written, escape ends it.
import { useState, type ReactNode } from 'react';
import type { KeyBinding } from '../../ui/contract';
import { useHoldsEscape, useKeys } from '../../ui/hooks';
import { TextField, useTheme } from '../../ui/kit';

export interface Find {
  /** What is searched for. */
  readonly query: string;
  /** The field has the keyboard: the lists take none meanwhile. */
  readonly typing: boolean;
  readonly type: (query: string) => void;
  readonly open: () => void;
  readonly keep: () => void;
  readonly end: () => void;
}

export function useFind(): Find {
  const [state, setState] = useState({ query: '', typing: false });
  return {
    ...state,
    type: (query) => setState({ query, typing: true }),
    open: () => setState((was) => ({ ...was, typing: true })),
    keep: () => setState((was) => ({ ...was, typing: false })),
    end: () => setState({ query: '', typing: false }),
  };
}

/** The keys of a list that can be searched. */
export function findKeys(find: Find): KeyBinding[] {
  const clear = find.query ? [{ key: 'escape', label: 'end search', run: find.end }] : [];
  return [{ key: '/', label: 'search', run: find.open }, ...clear];
}

export function FindLine({ find, focused }: Readonly<{ find: Find; focused: boolean }>): ReactNode {
  const theme = useTheme();
  const typing = focused && find.typing;
  useHoldsEscape(focused && (find.typing || find.query !== ''));
  useKeys(typing, [
    { key: 'return', label: 'keep', run: find.keep },
    { key: 'escape', label: 'end search', run: find.end },
  ]);
  if (!find.typing && !find.query) return null;
  return (
    <box height={1} flexShrink={0} flexDirection="row" paddingLeft={1}>
      <text flexShrink={0} fg={theme.accent}>
        {'Search '}
      </text>
      <TextField value={find.query} onChange={find.type} focused={typing} />
    </box>
  );
}
