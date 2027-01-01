// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A text as it is and as it would be, as one difference: a proposal, an older version, a file before it is written.
import type { ReactNode } from 'react';
import type { KeyBinding } from '../../ui/contract';
import { escapeIsHeld } from '../../ui/hooks';
import { DiffView } from '../../ui/kit';
import { withLf } from '../../ui/line-endings';
import { unified } from '../git/revision-diff';
import { useDiffKeys, type TabProps } from './tab-props';

export interface DifferenceProps {
  /** The name of the file it reads as, for its highlighting. */
  readonly path: string;
  readonly before: string;
  readonly after: string;
  readonly focused: boolean;
  readonly onDiff: TabProps['onDiff'];
}

export function Difference({ path, before, after, focused, onDiff }: DifferenceProps): ReactNode {
  useDiffKeys(onDiff);
  return <DiffView diff={unified(path, withLf(before), withLf(after))} path={path} focused={focused} />;
}

/** Escape beside a difference: while its find line is open, Escape closes that. */
export const backFromDiff = (close: () => void): KeyBinding => ({
  key: 'escape',
  label: 'back',
  run: () => {
    if (!escapeIsHeld()) close();
  },
});
