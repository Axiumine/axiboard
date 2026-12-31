// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A drag handle that resizes the panel beside it, for React code: the
// behaviour of the file panel's handle (file-panel.js setupPanelResizeHandle).
// A mousedown starts the drag (the handle gets .dragging, the page a
// col-resize cursor and no text selection); each mousemove gives the new
// size, never under `min`; the mouseup ends it and reports the final size
// (the caller saves it and refits what needs it).
//
//   <Splitter className="file-panel-resize-handle" min={200} edge="end"
//     startSize={() => panel.offsetWidth} onResize={w => setWidth(w)} onResizeEnd={save} />
import { useEffect, useRef, useState } from 'react';
import type { MouseEvent as ReactMouseEvent, ReactElement } from 'react';

/** Where a drag started: the panel's size then, and the pointer's x. */
export interface DragStart {
  size: number;
  x: number;
}

export interface DragLimits {
  min: number;
  edge?: 'start' | 'end';
}

/**
 * The size while dragging. edge 'end': the panel is after the handle (the
 * file panel on the right) and grows as the pointer goes left; 'start': it is
 * before it and grows as the pointer goes right.
 */
export function dragSize(start: DragStart, clientX: number, { min, edge = 'end' }: DragLimits): number {
  const delta = edge === 'end' ? start.x - clientX : clientX - start.x;
  return Math.max(min, start.size + delta);
}

export interface SplitterProps {
  className: string;
  min: number;
  edge?: 'start' | 'end';
  /** The panel's size when the drag starts. */
  startSize: () => number;
  onResize: (size: number) => void;
  onResizeEnd?: (size: number) => void;
}

export function Splitter({ className, min, edge = 'end', startSize, onResize, onResizeEnd }: Readonly<SplitterProps>): ReactElement {
  const [dragging, setDragging] = useState(false);
  const drag = useRef<{ start: DragStart; size: number } | null>(null);
  const latest = useRef({ min, edge, onResize, onResizeEnd });
  latest.current = { min, edge, onResize, onResizeEnd };
  const handle = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!dragging) return undefined;
    const doc = handle.current?.ownerDocument || document;
    const onMove = (e: MouseEvent) => {
      const d = drag.current;
      if (!d) return;
      d.size = dragSize(d.start, e.clientX, latest.current);
      latest.current.onResize(d.size);
    };
    const onUp = () => {
      const d = drag.current;
      drag.current = null;
      doc.body.style.cursor = '';
      doc.body.style.userSelect = '';
      setDragging(false);
      if (d) latest.current.onResizeEnd?.(d.size);
    };
    doc.addEventListener('mousemove', onMove);
    doc.addEventListener('mouseup', onUp);
    return () => {
      doc.removeEventListener('mousemove', onMove);
      doc.removeEventListener('mouseup', onUp);
    };
  }, [dragging]);

  const onMouseDown = (e: ReactMouseEvent) => {
    e.preventDefault();
    const size = startSize();
    drag.current = { start: { size, x: e.clientX }, size };
    const doc = handle.current?.ownerDocument || document;
    doc.body.style.cursor = 'col-resize';
    // nosemgrep: ajinabraham.njsscan.generic.hardcoded_secrets.node_username -- a CSS property that stops text selection, not a user name or a secret
    doc.body.style.userSelect = 'none';
    setDragging(true);
  };

  return <div ref={handle} className={className + (dragging ? ' dragging' : '')} onMouseDown={onMouseDown} />;
}
