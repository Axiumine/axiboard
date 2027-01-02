// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The notification center as a speech bubble out of the bell in the sidebar's
// strip: its tail points at the bell, it is as wide as the sidebar and as tall
// as its list, down to the sidebar's bottom at most, where the list scrolls. A
// click anywhere else, the bell, its X, Escape or a session opened from it
// close it, and so does Send, whose dialog is beside it. Its button opens the
// center in a window of its own instead, which stays. With the sidebar in its own window, the bubble is in that window.
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { CSSProperties, ReactElement } from 'react';
import { createPortal } from 'react-dom';
import type { ObservableValue } from '../../state/observable';
import { useValue } from '../../state/useStore';
import { Icon } from '../../ui/Icon';
import { ICONS, PICONS } from '../../ui/icons';
import { SIDEBAR_MIN_WIDTH } from '../../app/shell/state';
import { listenOnBothWindows } from '../sidebar/page-lookups';
import { NotificationCenter } from './NotificationCenter';
import { SendButton } from './NotificationDialogs';
import { NotificationsStore } from './store';
import { nodeOf } from '../../ui/event-target';

/** Between the bubble and the sidebar's edges, and how tall its tail is. */
const EDGE = 8;
const TAIL = 10;
/** The tail stays this far from the bubble's round corners. */
const CORNER = 22;

type Box = Pick<DOMRect, 'left' | 'right' | 'top' | 'bottom'>;

/** Where the bubble goes for a bell and its sidebar, and where its tail is, from its left edge. */
export function bubblePlace(bell: Box, sidebar: Box): { left: number; top: number; width: number; maxHeight: number; tail: number } {
  const left = sidebar.left + EDGE;
  const top = bell.bottom + TAIL;
  const width = sidebar.right - EDGE - left;
  const middle = (bell.left + bell.right) / 2 - left;
  return { left, top, width, maxHeight: sidebar.bottom - EDGE - top, tail: Math.max(CORNER, Math.min(middle, width - CORNER)) };
}

/** The least height the list of the notifications is given, where the window has it. */
const LEAST = 420;

/**
 * The same beside the column of a compact sidebar, whose whole width is `width`: the tail points at the bell from the
 * side, `tail` from the top, and the bubble reaches down to it even with a short list.
 */
export function bubbleBeside(bell: Box, column: Box, width: number): { left: number; top: number; width: number; minHeight: number; maxHeight: number; tail: number } {
  const bottom = column.bottom - EDGE;
  const top = Math.max(column.top + EDGE, Math.min(bell.top - CORNER, bottom - LEAST));
  const tail = Math.max(CORNER, Math.min((bell.top + bell.bottom) / 2 - top, bottom - top - CORNER));
  return { left: bell.right + TAIL + EDGE, top, width: width - 2 * EDGE, minHeight: tail + CORNER, maxHeight: bottom - top, tail };
}

/** How wide the sidebar is when it is whole, as it was left (style.css has the least). */
const wholeWidth = (sidebar: HTMLElement): number => parseInt(sidebar.style.width) || SIDEBAR_MIN_WIDTH;

const columnOf = (bell: HTMLElement): HTMLElement | null => bell.closest<HTMLElement>('#sidebar.collapsed');

/** The place of the bubble, again whenever the window changes size. */
function usePlace(bell: HTMLElement): CSSProperties {
  const now = (): CSSProperties => {
    const sidebar = bell.closest('#sidebar') ?? bell.ownerDocument.body;
    const column = columnOf(bell);
    const at = bell.getBoundingClientRect();
    const { tail, ...box } = column ? bubbleBeside(at, column.getBoundingClientRect(), wholeWidth(column)) : bubblePlace(at, sidebar.getBoundingClientRect());
    return { ...box, ['--tail' as string]: `${tail}px` };
  };
  const [place, setPlace] = useState(now);
  const latest = useRef(now);
  useLayoutEffect(() => {
    latest.current = now;
  });
  useEffect(
    () =>
      listenOnBothWindows('window', 'resize', () => {
        setPlace(latest.current());
      }),
    [],
  );
  return place;
}

/** Closes on Escape and on a press outside, but not while the center asks before a delete: that answers it. */
function useDismiss(bubble: { current: HTMLElement | null }, bell: HTMLElement, store: NotificationsStore, onClose: () => void): void {
  useEffect(() => {
    const asking = (): boolean => store.state.get().question !== null;
    const stopKeys = listenOnBothWindows(
      'document',
      'keydown',
      (event: KeyboardEvent) => {
        if (event.key !== 'Escape' || asking()) return;
        event.preventDefault();
        event.stopPropagation();
        onClose();
      },
      { capture: true },
    );
    const stopPresses = listenOnBothWindows(
      'document',
      'mousedown',
      (event) => {
        const at = nodeOf(event.target);
        // The bell closes it with its own click.
        if (!asking() && !bubble.current?.contains(at) && !bell.contains(at)) onClose();
      },
      { capture: true },
    );
    return () => {
      stopKeys();
      stopPresses();
    };
  }, [bubble, bell, store, onClose]);
}

function Bubble({ bell, onClose }: Readonly<{ bell: HTMLElement; onClose: () => void }>): ReactElement {
  const [store] = useState(() => new NotificationsStore());
  const bubble = useRef<HTMLDivElement>(null);
  const place = usePlace(bell);
  useDismiss(bubble, bell, store, onClose);
  useEffect(() => {
    bubble.current?.focus();
    bell.classList.add('open');
    bell.setAttribute('aria-expanded', 'true');
    return () => {
      bell.classList.remove('open');
      bell.setAttribute('aria-expanded', 'false');
    };
  }, [bell]);
  const popOut = (): void => {
    void window.api.openToolWindow('notifications');
    onClose();
  };
  return createPortal(
    <div className={columnOf(bell) ? 'notif-bubble is-beside' : 'notif-bubble'} role="dialog" aria-label="Notifications" data-react-owned="" tabIndex={-1} style={place} ref={bubble}>
      <svg className="notif-tail" width="22" height={TAIL + 1} viewBox="0 0 22 11" aria-hidden="true">
        <path d="M0 11 11 1 22 11" />
      </svg>
      <div className="notif-sheet">
        <div className="notif-head">
          <h3 className="notif-heading">Notifications</h3>
          <SendButton onOpened={onClose} />
          <button type="button" className="tool-window-btn" title="Open in a window of its own" aria-label="Open Notifications in a window of its own" onClick={popOut}>
            <Icon svg={ICONS.popOut(14)} />
          </button>
          <button type="button" className="tool-window-btn" title="Close" aria-label="Close" onClick={onClose}>
            <Icon svg={PICONS.x(14)} />
          </button>
        </div>
        <NotificationCenter store={store} onOpened={onClose} />
      </div>
    </div>,
    bell.ownerDocument.body,
  );
}

/** The bubble while `shown` says so. */
export function NotificationsBubble({ bell, shown }: Readonly<{ bell: HTMLElement; shown: ObservableValue<boolean> }>): ReactElement | null {
  const open = useValue(shown);
  const [close] = useState(() => () => {
    shown.set(false);
  });
  return open ? <Bubble bell={bell} onClose={close} /> : null;
}
