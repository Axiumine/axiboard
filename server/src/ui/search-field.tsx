// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The search box over a list or a page: what is written filters at once. Enter keeps the search and gives the keys back,
// Escape ends it, Tab chooses where it looks.
import type { ReactNode } from 'react';
import { useHoldsEscape, useKeys } from './hooks';
import { TextField, type TextFieldProps } from './text-field';
import { useTheme } from './theme';

export interface SearchFieldProps {
  readonly query: string;
  /** Where it looks, in words. */
  readonly where: string;
  /** What the empty field says, when it is not the sessions that are searched. */
  readonly placeholder?: string | undefined;
  readonly focused: boolean;
  readonly onType: (query: string) => void;
  readonly onKeep: () => void;
  readonly onEnd: () => void;
  readonly onWhere: () => void;
}

/** The line of a search: its label, then what the search puts after it. */
export function SearchRow({ children }: Readonly<{ children: ReactNode }>): ReactNode {
  const theme = useTheme();
  return (
    <box height={1} flexShrink={0} flexDirection="row" paddingLeft={1}>
      <text flexShrink={0} fg={theme.accent}>
        {'Search '}
      </text>
      {children}
    </box>
  );
}

/** A field that takes what is left of the line. */
export function WideField(props: Readonly<Pick<TextFieldProps, 'value' | 'onChange' | 'focused' | 'placeholder'>>): ReactNode {
  return (
    <box flexGrow={1} flexShrink={1} flexBasis={0} flexDirection="row">
      <TextField {...props} />
    </box>
  );
}

export function SearchField({ query, where, placeholder = 'Search sessions...', focused, onType, onKeep, onEnd, onWhere }: SearchFieldProps): ReactNode {
  const theme = useTheme();
  useHoldsEscape(focused);
  useKeys(focused, [
    { key: 'return', label: 'keep', run: onKeep },
    { key: 'escape', label: 'end search', run: onEnd },
    { key: 'tab', label: 'search in', run: onWhere },
  ]);
  return (
    <SearchRow>
      <WideField value={query} onChange={onType} focused={focused} placeholder={placeholder} />
      <text flexShrink={1} wrapMode="none" truncate fg={theme.muted}>{` · ${where}`}</text>
    </SearchRow>
  );
}
