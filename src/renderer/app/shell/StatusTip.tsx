// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The tooltip over the status bar: what the part under the pointer says in full (data-tip), and, for the memory and the
// quotas, a button that opens their page in a window of its own (data-window on them or around them, main openToolWindow).
// The pointer can move onto it to reach the button, so it waits a moment before it goes, as the tooltips of the sidebar's
// strip do (views/sidebar/tips.tsx).
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { MouseEvent, ReactElement } from 'react';
import { createPortal } from 'react-dom';
import { svgElements } from '../../ui/Icon';
import { ICONS } from '../../ui/icons';
import { useGlobalEvent } from '../../views/sidebar/owner-document';

const SHOW_AFTER_MS = 350;
const HIDE_AFTER_MS = 200;
/** Its distance from the bar, and from the sides of the window. */
const GAP = 5;
const MARGIN = 6;

interface Shown {
  text: string;
  /** The window its button opens; without one there is no button. */
  window: string | undefined;
  /** The part it is about, for its place. */
  part: HTMLElement;
}

function TipBox({ shown, onEnter, onLeave, onOpened }: Readonly<{ shown: Shown; onEnter: () => void; onLeave: () => void; onOpened: () => void }>): ReactElement {
  const box = useRef<HTMLDivElement>(null);
  const [left, setLeft] = useState(MARGIN);
  const { part, text } = shown;
  const { left: from, width, top } = part.getBoundingClientRect();
  // Centred over its part, once its own width is known.
  useLayoutEffect(() => {
    const own = box.current?.offsetWidth ?? 0;
    setLeft(Math.round(Math.max(MARGIN, Math.min(from + width / 2 - own / 2, window.innerWidth - own - MARGIN))));
  }, [from, width, text]);
  const kind = shown.window;
  return (
    <div ref={box} className="sidebar-tip status-tip" role="tooltip" style={{ left, bottom: window.innerHeight - top + GAP }} onMouseEnter={onEnter} onMouseLeave={onLeave}>
      <span>{text}</span>
      {kind ? (
        <button
          type="button"
          className="status-tip-window"
          onClick={() => {
            onOpened();
            void window.api.openToolWindow(kind);
          }}
        >
          {svgElements(ICONS.popOut(13))}
          <span>Open in its own window</span>
        </button>
      ) : null}
    </div>
  );
}

export interface StatusTip {
  /** For the bar's parts with a data-tip in them: heard on the part or on what holds several. */
  over: (event: MouseEvent<HTMLElement>) => void;
  leave: () => void;
  /** At once: the part was clicked, and its page opens. */
  hide: () => void;
  tip: ReactElement | null;
}

export function useStatusTip(): StatusTip {
  const [shown, setShown] = useState<Shown | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const stop = (): void => {
    clearTimeout(timer.current);
  };
  const later = (ms: number, run: () => void): void => {
    stop();
    timer.current = setTimeout(run, ms);
  };
  useEffect(() => stop, []);

  const hide = (): void => {
    stop();
    setShown(null);
  };
  const leave = (): void => {
    later(HIDE_AFTER_MS, hide);
  };
  const over = (event: MouseEvent<HTMLElement>): void => {
    const part = event.target instanceof Element ? event.target.closest<HTMLElement>('[data-tip]') : null;
    const text = part?.dataset.tip;
    if (!part || !text) return;
    const show = (): void => {
      setShown({ text, window: part.closest<HTMLElement>('[data-window]')?.dataset.window, part });
    };
    // Already reading along the bar: the next one shows at once.
    if (shown) {
      stop();
      show();
    } else later(SHOW_AFTER_MS, show);
  };
  useGlobalEvent('document', 'keydown', (event: KeyboardEvent) => {
    if (event.key === 'Escape') hide();
  });
  useGlobalEvent('window', 'blur', hide);
  useGlobalEvent('window', 'resize', hide);

  const tip = shown ? createPortal(<TipBox shown={shown} onEnter={stop} onLeave={leave} onOpened={hide} />, shown.part.ownerDocument.body) : null;
  return { over, leave, hide, tip };
}
