// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// One way to say what is loading, what is empty and what failed. What was already read stays on screen.
import type { ReactNode } from 'react';
import type { Loaded } from './hooks';
import { plainText } from './plain-text';
import { useTheme } from './theme';
import { colorOf, type Tone } from './tone';

/** A line of its own, such as 'Loading…' or 'No sessions'. */
export function Message({ text, tone = 'muted' }: Readonly<{ text: string; tone?: Tone }>): ReactNode {
  const theme = useTheme();
  return (
    <box paddingLeft={1} paddingRight={1} flexShrink={0}>
      <text fg={colorOf(theme, tone)}>{plainText(text)}</text>
    </box>
  );
}

export interface StateProps<T> {
  /** What useLoaded answers. */
  readonly of: Pick<Loaded<T>, 'data' | 'error' | 'loading'>;
  /** What to say when there is nothing in the answer, and how to tell. A list is empty when it has no item. */
  readonly empty?: string;
  readonly isEmpty?: (data: T) => boolean;
  readonly children: (data: T) => ReactNode;
}

// Array.isArray alone makes an `any[]` of what it is given.
const isList = (data: unknown): data is readonly unknown[] => Array.isArray(data);
const noItems = (data: unknown): boolean => isList(data) && data.length === 0;

export function State<T>({ of, empty, isEmpty = noItems, children }: StateProps<T>): ReactNode {
  const failed = of.error ? <Message text={`Error: ${of.error}`} tone="danger" /> : null;
  if (of.data === undefined) return failed ?? <Message text={of.loading ? 'Loading…' : (empty ?? 'Nothing here')} />;
  return (
    <box flexDirection="column" flexGrow={1} flexShrink={1} flexBasis={0} minHeight={1}>
      {failed}
      {empty && isEmpty(of.data) ? <Message text={empty} /> : children(of.data)}
    </box>
  );
}
