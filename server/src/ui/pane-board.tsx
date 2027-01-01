// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The panes of a split layout on screen, with their lines, which the mouse drags.
//
//   <PaneBoard tree={tree} front={front} maximized={false} pane={(session) => <…/>} onResize={save} />
//
// A pane is drawn under its session's id: what `pane` draws for a session stays as it is when the layout changes around
// it. A pane that is not on screen (another one is maximized) is taken down, not hidden.
import type { BoxRenderable } from '@opentui/core';
import { setTileRatio, tileIsSplit } from '@axiboard/shared/tile-layout';
import type { TileNode } from '@axiboard/shared/tile-layout-types';
import { useRef, useState, type ReactNode } from 'react';
import { draggedRatio, paneRects, type Divider } from './pane-geometry';
import { useTheme } from './theme';

export interface PaneBoardProps {
  readonly tree: TileNode;
  /** The pane in front: with `maximized`, and with a tree of one pane, it is the only one drawn. */
  readonly front: string;
  readonly maximized: boolean;
  readonly pane: (session: string) => ReactNode;
  /** A line was dragged: the tree with its new share. */
  readonly onResize: (tree: TileNode | null) => void;
}

interface Size {
  readonly width: number;
  readonly height: number;
}

const FILL = { left: 0, top: 0, width: '100%', height: '100%' } as const;

type Place = { readonly left: number; readonly top: number; readonly width: number; readonly height: number } | typeof FILL;

function placesOf({ tree, front, maximized }: PaneBoardProps, size: Size): { panes: { session: string; place: Place }[]; dividers: readonly Divider[] } {
  if (maximized || !tileIsSplit(tree)) return { panes: [{ session: front, place: FILL }], dividers: [] };
  const { panes, dividers } = paneRects(tree, { x: 0, y: 0, ...size });
  return { panes: panes.map(({ session, rect }) => ({ session, place: { left: rect.x, top: rect.y, width: rect.width, height: rect.height } })), dividers };
}

function Line({ divider, onDrag }: Readonly<{ divider: Divider; onDrag: (x: number, y: number) => void }>): ReactNode {
  const theme = useTheme();
  const { line, upright } = divider;
  return <box position="absolute" left={line.x} top={line.y} width={line.width} height={line.height} border={upright ? ['left'] : ['top']} borderColor={theme.border} onMouseDrag={(event) => onDrag(event.x, event.y)} />;
}

export function PaneBoard(props: PaneBoardProps): ReactNode {
  const { tree, pane, onResize } = props;
  const board = useRef<BoxRenderable>(null);
  // Measured also while one pane fills the board: a split then knows its room at once.
  const [width, setWidth] = useState(0);
  const [height, setHeight] = useState(0);
  const measure = (): void => {
    if (board.current) {
      setWidth(board.current.width);
      setHeight(board.current.height);
    }
  };
  const drag = (divider: Divider, x: number, y: number): void => {
    if (board.current) onResize(setTileRatio(tree, divider.path, draggedRatio(divider, x - board.current.screenX, y - board.current.screenY)));
  };
  const { panes, dividers } = placesOf(props, { width, height });
  return (
    <box ref={board} onSizeChange={measure} flexGrow={1} flexShrink={1} flexBasis={0} minHeight={1}>
      {panes.map(({ session, place }) => (
        <box key={session} position="absolute" {...place} flexDirection="column" overflow="hidden">
          {pane(session)}
        </box>
      ))}
      {dividers.map((divider) => (
        <Line key={`line ${divider.path.join('')}`} divider={divider} onDrag={(x, y) => drag(divider, x, y)} />
      ))}
    </box>
  );
}
