// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A page over a page, as a text being written or a picture: what is under it stays as it was, out of sight and without
// the keyboard. While it is there, with the keyboard, Escape is its own and no page under it goes back.
//
//   const over = useOver();
//   over.open((close, focused) => <Composer onClose={close} focused={focused} />);
//   <Overlaid over={over} focused={focused}>{(live) => <List focused={live} />}</Overlaid>
import { useCallback, useState, type ReactNode } from 'react';
import { useHoldsEscape } from '../../ui/hooks';

type Draw = (close: () => void, focused: boolean) => ReactNode;

export interface Over {
  readonly drawn: Draw | null;
  readonly open: (draw: Draw) => void;
  readonly close: () => void;
}

export function useOver(): Over {
  const [shown, setShown] = useState<{ readonly draw: Draw } | null>(null);
  const open = useCallback((draw: Draw) => setShown({ draw }), []);
  const close = useCallback(() => setShown(null), []);
  return { drawn: shown?.draw ?? null, open, close };
}

const WHOLE = { flexGrow: 1, flexShrink: 1, flexBasis: 0, minHeight: 1 } as const;

export function Overlaid({ over, focused, children }: Readonly<{ over: Over; focused: boolean; children: (focused: boolean) => ReactNode }>): ReactNode {
  const under = over.drawn === null;
  // Not while it is out of sight: Escape is then another page's.
  useHoldsEscape(!under && focused);
  return (
    <>
      {over.drawn ? (
        <box flexDirection="column" {...WHOLE}>
          {over.drawn(over.close, focused)}
        </box>
      ) : null}
      <box flexDirection="column" visible={under} {...(under ? WHOLE : { height: 0 })}>
        {children(focused && under)}
      </box>
    </>
  );
}
