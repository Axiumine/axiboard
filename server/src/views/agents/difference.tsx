// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A text as it is and as it would be, as one difference: a proposal, an older version, a file before it is written.
// Where the difference cannot be shown to its end, the two texts are shown whole instead: a yes may depend on them.
import { lineDiff } from '@axiboard/shared/git-line-diff';
import type { ReactNode } from 'react';
import type { KeyBinding } from '../../ui/contract';
import { cutDiff } from '../../ui/diff-split';
import { escapeIsHeld } from '../../ui/hooks';
import { DiffView, Message, Scroll, useTheme } from '../../ui/kit';
import { withLf } from '../../ui/line-endings';
import { PlainWords } from '../../ui/long-text';
import { sourceText } from '../../ui/plain-text';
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

type Texts = Readonly<Pick<DifferenceProps, 'before' | 'after' | 'focused'>>;

function BothWhole({ before, after, focused }: Texts): ReactNode {
  const theme = useTheme();
  return (
    <Scroll focused={focused} wrap>
      <Message text="Too long to compare line by line: the new text, then the one that is there now." tone="warning" />
      <PlainWords text={sourceText(after)} color={theme.text} />
      <Message text="As it is now:" tone="accent" />
      <PlainWords text={sourceText(before)} color={theme.text} />
    </Scroll>
  );
}

export function Difference({ path, before, after, focused, onDiff }: DifferenceProps): ReactNode {
  useDiffKeys(onDiff);
  const [old, next] = [withLf(before), withLf(after)];
  const diff = unified(path, old, next);
  const isWhole = !lineDiff(old, next).some((line) => line.kind === 'meta') && cutDiff(sourceText(diff)).word === null;
  return isWhole ? <DiffView diff={diff} path={path} focused={focused} /> : <BothWhole before={old} after={next} focused={focused} />;
}

/** Escape beside a difference: while its find line is open, Escape closes that. */
export const backFromDiff = (close: () => void): KeyBinding => ({
  key: 'escape',
  label: 'back',
  run: () => {
    if (!escapeIsHeld()) close();
  },
});
