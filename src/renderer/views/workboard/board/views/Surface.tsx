// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Surface.tsx — the board itself on the screen: its layers, and what the pointer, the wheel, the clipboard and a drop do
// on it.
import { useEffect, useLayoutEffect, useRef, type ClipboardEvent, type DragEvent, type MouseEvent, type ReactElement, type RefObject } from 'react';
import { clipboardData, takeDrop } from '../commands/transfer';
import { boardMenu, elementMenu } from '../commands/menus';
import { doubleClick } from '../hands/double';
import { hitTest } from '../hands/hit';
import { pointerDown, pointerMove, pointerUp } from '../hands/pointer';
import { wheel } from '../hands/touch';
import { useKit, useUi, type Kit } from '../kit';
import { select } from '../session/select';
import { Overlay } from './Overlay';
import { World } from './World';

interface Refs {
  surface: RefObject<HTMLDivElement | null>;
  world: RefObject<HTMLDivElement | null>;
  top: RefObject<HTMLDivElement | null>;
  overview: RefObject<HTMLCanvasElement | null>;
}

function useLayers(kit: Kit, refs: Refs): void {
  const { surface, world, top, overview } = refs;
  useLayoutEffect(() => {
    if (!surface.current || !world.current || !top.current || !overview.current) return undefined;
    return kit.engine.attach({ surface: surface.current, world: world.current, top: top.current, overview: overview.current });
  }, [kit, surface, world, top, overview]);
  useEffect(() => {
    const node = surface.current;
    if (!node) return undefined;
    // React's wheel events cannot stop the page from scrolling or zooming.
    const onWheel = (event: WheelEvent): void => wheel(kit, event);
    node.addEventListener('wheel', onWheel, { passive: false });
    return () => node.removeEventListener('wheel', onWheel);
  }, [kit, surface]);
}

const isField = (target: EventTarget): boolean => target instanceof Element && target.closest('input, textarea, [contenteditable="true"]') !== null;

function openMenu(kit: Kit, event: MouseEvent): void {
  if (isField(event.target)) return;
  event.preventDefault();
  const at = kit.engine.pointAt(event.clientX, event.clientY);
  const hit = hitTest(kit, at);
  const on = hit && !hit.isGround ? hit.element : null;
  if (on && !kit.ui.getState().selection.has(on.id)) select(kit, [on.id]);
  if (!on) select(kit, []);
  const [x, y] = kit.engine.localAt(event.clientX, event.clientY);
  kit.ui.setState({ popup: { kind: 'menu', at: { x, y }, label: on ? 'Element' : 'Board', items: on ? elementMenu(kit) : boardMenu(kit, at) } });
}

function useHandlers(kit: Kit) {
  const pointer = useRef<readonly [number, number] | undefined>(undefined);
  const where = () => pointer.current && kit.engine.pointAt(...pointer.current);
  return {
    onPointerDown: (event: React.PointerEvent) => pointerDown(kit, event),
    onPointerMove: (event: React.PointerEvent) => {
      pointer.current = [event.clientX, event.clientY];
      pointerMove(kit, event.nativeEvent);
    },
    onPointerUp: (event: React.PointerEvent) => pointerUp(kit, event.nativeEvent),
    onPointerCancel: (event: React.PointerEvent) => pointerUp(kit, event.nativeEvent),
    onPointerLeave: () => {
      pointer.current = undefined;
    },
    onDoubleClick: (event: MouseEvent) => {
      if (!isField(event.target)) doubleClick(kit, kit.engine.pointAt(event.clientX, event.clientY));
    },
    onContextMenu: (event: MouseEvent) => openMenu(kit, event),
    onCopy: (event: ClipboardEvent) => clipboardData(kit, event, 'copy'),
    onCut: (event: ClipboardEvent) => clipboardData(kit, event, 'cut'),
    onPaste: (event: ClipboardEvent) => clipboardData(kit, event, 'paste', where()),
    onDragOver: (event: DragEvent) => event.preventDefault(),
    onDrop: (event: DragEvent) => takeDrop(kit, event),
    onBlur: () => kit.ui.setState({ isSpaceDown: false }),
  };
}

export function Surface({ surface }: Readonly<{ surface: RefObject<HTMLDivElement | null> }>): ReactElement {
  const kit = useKit();
  const world = useRef<HTMLDivElement>(null);
  const top = useRef<HTMLDivElement>(null);
  const overview = useRef<HTMLCanvasElement>(null);
  useLayers(kit, { surface, world, top, overview });
  const handlers = useHandlers(kit);
  const tool = useUi((state) => state.tool);
  const isSpaceDown = useUi((state) => state.isSpaceDown);
  const isBusy = useUi((state) => state.isBusy);
  const active = useUi((state) => (state.selection.size === 1 ? `wb-el-${[...state.selection][0] ?? ''}` : undefined));
  return (
    <div ref={surface} className={`wb-surface${isBusy ? ' is-busy' : ''}`} data-tool={isSpaceDown ? 'hand' : tool} tabIndex={0} role="application" aria-label="Board" aria-roledescription="Board canvas" aria-activedescendant={active} {...handlers}>
      <div ref={world} className="wb-world">
        <World />
      </div>
      <canvas ref={overview} className="wb-overview" hidden />
      <div ref={top} className="wb-top">
        <Overlay />
      </div>
    </div>
  );
}
