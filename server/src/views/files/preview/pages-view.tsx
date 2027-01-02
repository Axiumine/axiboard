// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A document of pages or slides, one at a time: left and right turn them, "p" goes to one.
import { useState, type ReactNode } from 'react';
import { useKeys, useShell } from '../../../ui/hooks';
import { Scroll } from '../../../ui/scroll';
import { Message } from '../../../ui/state';

interface PagesProps {
  readonly count: number;
  /** 'Page' or 'Slide'. */
  readonly unit: string;
  readonly focused: boolean;
  readonly children: (page: number) => ReactNode;
}

export function Pages({ count, unit, focused, children }: PagesProps): ReactNode {
  const { dialogs } = useShell();
  const [page, setPage] = useState(0);
  const go = (to: number): void => setPage(Math.max(0, Math.min(count - 1, to)));
  const ask = async (): Promise<void> => {
    const written = await dialogs.prompt({ title: `Go to ${unit.toLowerCase()}`, label: `1 to ${count}`, verb: 'jump' });
    const number = Number(written);
    if (Number.isInteger(number) && number > 0) go(number - 1);
  };
  // A file written to again may have fewer.
  const shown = Math.min(page, count - 1);
  useKeys(focused, [
    { key: 'left', label: 'previous', run: () => go(shown - 1) },
    { key: 'right', label: 'next', run: () => go(shown + 1) },
    { key: 'p', label: `go to ${unit.toLowerCase()}`, run: () => void ask() },
  ]);
  return (
    <box flexDirection="column" flexGrow={1} flexShrink={1} flexBasis={0} minHeight={1}>
      <Message text={`${unit} ${shown + 1} of ${count}`} tone="accent" />
      <Scroll key={shown} focused={focused} wrap>
        <box flexDirection="column" flexShrink={0} paddingLeft={1} paddingRight={1}>
          {children(shown)}
        </box>
      </Scroll>
    </box>
  );
}
