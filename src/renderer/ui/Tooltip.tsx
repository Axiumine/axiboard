// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Tooltips for React code, with the legacy placements:
// - at the pointer (terminal-links.js createTooltip, the terminal's link
//   tooltip): 12px right of it and 20px under it, over it when there is no
//   room below, kept 8px inside the window;
// - under an element, centred (sidebar-tips.js, the sidebar strip's tabs):
//   6px under it, kept 6px inside the window.
// <Tooltip> draws the box (role="tooltip", the class the caller gives, e.g.
// "xterm-hover terminal-link-tooltip" or "sidebar-tip") where one of them says.
import { useLayoutEffect, useRef } from 'react';
import type { ReactElement, ReactNode } from 'react';
import type { Rect, Viewport } from './menu-model';

/** createTooltip's show(): where a w×h tooltip goes for a pointer at (clientX, clientY). */
export function pointerTooltipPlacement(pointer: { clientX: number; clientY: number }, size: { w: number; h: number }, view: Viewport): { left: number; top: number } {
  const x = Math.max(8, Math.min(pointer.clientX + 12, view.innerWidth - size.w - 8));
  let y = pointer.clientY + 20;
  if (y + size.h > view.innerHeight - 8) y = pointer.clientY - size.h - 12;
  return { left: x, top: Math.max(8, y) };
}

/** sidebar-tips.js place(): where a tooltip `width` wide goes under `anchor`, centred. */
export function anchorTooltipPlacement(anchor: Rect & { width: number }, width: number, view: Viewport): { left: number; top: number } {
  const left = Math.max(6, Math.min(anchor.left + anchor.width / 2 - width / 2, view.innerWidth - width - 6));
  return { left: Math.round(left), top: Math.round(anchor.bottom + 6) };
}

export type TooltipAt = { pointer: { clientX: number; clientY: number } } | { anchor: Element };

export interface TooltipProps {
  className: string;
  at: TooltipAt;
  id?: string;
  children?: ReactNode;
}

export function Tooltip({ className, at, id, children }: Readonly<TooltipProps>): ReactElement {
  const el = useRef<HTMLDivElement | null>(null);
  useLayoutEffect(() => {
    const node = el.current;
    /* v8 ignore if -- the ref is set before the layout effect runs */ if (!node) return;
    const view = node.ownerDocument.defaultView || window;
    if ('pointer' in at) {
      node.style.left = '0px';
      node.style.top = '0px';
      const rect = node.getBoundingClientRect();
      const { left, top } = pointerTooltipPlacement(at.pointer, { w: rect.width, h: rect.height }, view);
      node.style.left = `${left}px`;
      node.style.top = `${top}px`;
    } else {
      const { left, top } = anchorTooltipPlacement(at.anchor.getBoundingClientRect(), node.offsetWidth, at.anchor.ownerDocument.defaultView || view);
      node.style.left = `${left}px`;
      node.style.top = `${top}px`;
    }
  });
  return (
    <div className={className} role="tooltip" id={id} ref={el}>
      {children}
    </div>
  );
}
