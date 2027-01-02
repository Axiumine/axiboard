// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The options of a find bar, each turned on and off by a press on its name; on, it stands in brackets.
import type { ReactNode } from 'react';
import { useTheme } from './theme';

interface FindTogglesProps<K extends string> {
  readonly toggles: readonly { readonly option: K; readonly label: string }[];
  readonly on: Readonly<Partial<Record<NoInfer<K>, boolean | undefined>>>;
  readonly flip: (option: NoInfer<K>) => void;
  /** What stands between one and the next, beyond the space a name has on each side while it is off. */
  readonly gap?: string;
}

export function FindToggles<K extends string>({ toggles, on, flip, gap = '' }: FindTogglesProps<K>): ReactNode {
  const theme = useTheme();
  return toggles.map(({ option, label }) => (
    <text key={option} flexShrink={0} fg={on[option] ? theme.accent : theme.muted} onMouseDown={() => flip(option)}>
      {on[option] ? `[${label}]${gap}` : ` ${label} ${gap}`}
    </text>
  ));
}
