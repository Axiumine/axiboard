// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A small menu under what opened it: closed by Escape, by a click outside and by who chooses.
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import type { ReactElement, ReactNode } from 'react';

export interface MenuAt {
  /** The button or header it hangs from. */
  anchor: Element;
}

function placeOf(anchor: Element, menu: HTMLElement): { left: number; top: number } {
  const from = anchor.getBoundingClientRect();
  const view = menu.ownerDocument.documentElement;
  const left = Math.max(8, Math.min(from.left, view.clientWidth - menu.offsetWidth - 8));
  const below = from.bottom + 4;
  const top = below + menu.offsetHeight > view.clientHeight - 8 ? Math.max(8, from.top - menu.offsetHeight - 4) : below;
  return { left, top };
}

export function Menu({ anchor, label, onClose, children }: Readonly<MenuAt & { label: string; onClose: () => void; children: ReactNode }>): ReactElement {
  const ref = useRef<HTMLDivElement>(null);
  const [place, setPlace] = useState<{ left: number; top: number }>({ left: -999, top: -999 });
  useLayoutEffect(() => {
    if (ref.current) setPlace(placeOf(anchor, ref.current));
  }, [anchor, children]);
  useEffect(() => {
    const menu = ref.current;
    const page = menu?.ownerDocument;
    menu?.querySelector<HTMLElement>('input,select,button')?.focus();
    const outside = (event: Event): void => {
      const target = event.target as Node;
      if (!menu?.contains(target) && !anchor.contains(target)) onClose();
    };
    page?.addEventListener('pointerdown', outside, true);
    return () => page?.removeEventListener('pointerdown', outside, true);
  }, [anchor, onClose]);
  // In the body of the page the anchor is in: a row moved by a transform would take a fixed box with it.
  return createPortal(
    <div
      ref={ref}
      className="wbd-menu"
      role="dialog"
      aria-label={label}
      style={place}
      onKeyDown={(event) => {
        event.stopPropagation();
        if (event.key === 'Escape') onClose();
      }}
    >
      {children}
    </div>,
    anchor.ownerDocument.body,
  );
}

export function MenuItem({ icon, onClick, isOn, isDanger, children }: Readonly<{ icon?: string | undefined; onClick: () => void; isOn?: boolean; isDanger?: boolean; children: ReactNode }>): ReactElement {
  return (
    <button type="button" className={`wbd-item${isOn ? ' wbd-on' : ''}${isDanger ? ' wbd-danger' : ''}`} onClick={onClick} aria-pressed={isOn}>
      {icon && <span className="wbd-item-icon">{icon}</span>}
      {children}
    </button>
  );
}
