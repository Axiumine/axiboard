// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The room of the cards: it is measured, the cards and the headings are placed in it (layout.ts), and only the ones in
// sight are drawn. A card off screen is taken down: its terminal is detached and costs nothing.
import type { BoxRenderable } from '@opentui/core';
import { useEffect, useRef, useState, type ReactNode, type RefObject } from 'react';
import { Message } from '../../ui/state';
import { arrange, type Arranged, type Cell, type Grid, type Heading, type Size } from './layout';
import type { PagePlaces } from './memory';
import type { Shown } from './model';

export interface BoardProps {
  readonly groups: readonly Shown[];
  readonly grid: Grid;
  readonly front: string | null;
  /** The session whose card fills the page. */
  readonly maximized: string | null;
  readonly places: PagePlaces;
  /** Where the last draw put everything, for the keys. */
  readonly drawn: RefObject<Arranged | null>;
  readonly onPaged: (page: number, pages: number) => void;
  /** What to say when there is no card. */
  readonly empty: string;
  readonly card: (cell: Cell) => ReactNode;
  readonly heading: (heading: Heading) => ReactNode;
}

function useSize(): { ref: RefObject<BoxRenderable | null>; size: Size; measure: () => void } {
  const ref = useRef<BoxRenderable>(null);
  const [width, setWidth] = useState(0);
  const [height, setHeight] = useState(0);
  const measure = (): void => {
    if (ref.current) {
      setWidth(ref.current.width);
      setHeight(ref.current.height);
    }
  };
  return { ref, size: { width, height }, measure };
}

/** The maximized card alone, over the whole room; null when none is, it is gone, or the room is not measured. */
function alone(groups: readonly Shown[], maximized: string | null, size: Size): Cell | null {
  const item = groups.flatMap((group) => group.items).find((one) => one.kind === 'card' && one.key === maximized);
  return item && size.width > 0 ? { item, x: 0, y: 0, ...size } : null;
}

export function Board(props: BoardProps): ReactNode {
  const { groups, grid, front, maximized, places, drawn, onPaged, empty, card, heading } = props;
  const { ref, size, measure } = useSize();
  // Nothing is drawn before the room is measured: a terminal is never given a size it will not keep.
  const arranged = arrange(groups, grid, { size, at: { front, offset: places.offset } });
  drawn.current = arranged;
  if (arranged.cells.length) places.offset = arranged.offset;
  const { page, pages } = arranged;
  useEffect(() => onPaged(page, pages), [page, pages, onPaged]);
  const full = alone(groups, maximized, size);
  const cells = full ? [full] : arranged.cells;
  return (
    <box ref={ref} onSizeChange={measure} flexGrow={1} flexShrink={1} flexBasis={0} minHeight={1} overflow="hidden">
      {groups.length ? null : <Message text={empty} />}
      {full ? null : arranged.headings.map(heading)}
      {cells.map((cell) => (
        <box key={cell.item.key} position="absolute" left={cell.x} top={cell.y} width={cell.width} height={cell.height} flexDirection="column" overflow="hidden">
          {card(cell)}
        </box>
      ))}
    </box>
  );
}
