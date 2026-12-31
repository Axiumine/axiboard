// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A popover hung under (or over) an anchor, for React code: the placement and
// dismissal of the legacy popovers (dialogs.js showNewSessionPopover, the
// .new-session-popover, .task-popover, .ax-view-popover): under the anchor,
// over it when there is no room below, kept inside the window; a mousedown
// outside it and its anchor closes it, from the tick after it opened. It opens
// in the window the user is in (overlay routing), as a portal marked
// data-react-owned. Keep the legacy class (className) so the CSS holds.
//
//   {open && <Popover className="new-session-popover" anchor={button} onClose={() => setOpen(false)}>…</Popover>}
import { useEffect, useLayoutEffect, useRef } from 'react';
import type { ReactElement, ReactNode } from 'react';
import { createPortal } from 'react-dom';
import type { Rect, Viewport } from './menu-model';
import { useOverlayTarget } from './overlay-target';
import { nodeOf } from './event-target';

/**
 * Where a popover of size w×h goes for an anchor (showNewSessionPopover's
 * position()): 4px under it, or 4px over it when it would pass the window's
 * bottom; its left at the anchor's, kept 8px from the right edge and at 0 or more.
 */
export function popoverPlacement(anchor: Rect, size: { w: number; h: number }, view: Viewport): { left: number; top: number } {
  const top = anchor.bottom + 4 + size.h > view.innerHeight ? anchor.top - size.h - 4 : anchor.bottom + 4;
  const left = Math.max(0, Math.min(anchor.left, view.innerWidth - size.w - 8));
  return { left, top };
}

export interface PopoverProps {
  anchor: Element;
  className: string;
  children?: ReactNode;
  onClose: () => void;
  /** Escape closes it too (the legacy new-session popover does not listen to keys). */
  closeOnEscape?: boolean;
}

export function Popover({ anchor, className, children, onClose, closeOnEscape = false }: PopoverProps): ReactElement {
  const target = useOverlayTarget('menu');
  const el = useRef<HTMLDivElement | null>(null);
  const closeRef = useRef(onClose);
  closeRef.current = onClose;

  useLayoutEffect(() => {
    const node = el.current;
    /* v8 ignore if -- the ref is set before the layout effect runs */ if (!node) return;
    const view = node.ownerDocument.defaultView || window;
    const { left, top } = popoverPlacement(anchor.getBoundingClientRect(), { w: node.offsetWidth, h: node.offsetHeight }, view);
    node.style.top = `${top}px`;
    node.style.left = `${left}px`;
  });

  useEffect(() => {
    const doc = target.document;
    const onDown = (e: Event) => {
      if (!el.current?.contains(nodeOf(e.target)) && e.target !== anchor) closeRef.current();
    };
    const onKey = (e: KeyboardEvent) => {
      if (closeOnEscape && e.key === 'Escape') closeRef.current();
    };
    const timer = setTimeout(() => {
      doc.addEventListener('mousedown', onDown);
      doc.addEventListener('keydown', onKey);
    }, 0);
    return () => {
      clearTimeout(timer);
      doc.removeEventListener('mousedown', onDown);
      doc.removeEventListener('keydown', onKey);
    };
  }, [anchor, closeOnEscape, target.document]);

  return createPortal(
    <div className={className} data-react-owned="" ref={el}>
      {children}
    </div>,
    target.body,
  );
}
