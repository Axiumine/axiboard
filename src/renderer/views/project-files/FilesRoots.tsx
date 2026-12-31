// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The folders' tabs of the Files tab: one row, with a toggle that adds the rows when they
// do not all fit.
import { useLayoutEffect, useRef, useState } from 'react';
import { present } from '../../../common/present';
import { Html } from './HtmlNodes';

export interface RootTab {
  path: string;
  label: string;
  icon: string;
  active: boolean;
}

export function RootTabs({ roots, onPick }: Readonly<{ roots: RootTab[]; onPick?: (path: string) => void }>) {
  return (
    <>
      {roots.map((root) => (
        <button key={root.path} type="button" className={`ws-files-root${root.active ? ' active' : ''}`} role="tab" aria-selected={root.active} data-root={root.path} title={root.path} onClick={() => onPick?.(root.path)}>
          <Html html={root.icon} />
          <span>{root.label}</span>
        </button>
      ))}
    </>
  );
}

/** The space between two tabs, as the style sheet has it. */
const GAP = 4;

function tabsOf(list: HTMLElement): HTMLElement[] {
  return Array.from(list.querySelectorAll<HTMLElement>('[role="tab"]'));
}

/**
 * Whether the tabs need more than one row of the whole strip, the toggle's room aside. A
 * strip that is not laid out yet (no width) needs none.
 */
function needsRows(list: HTMLElement): boolean {
  if (!list.clientWidth) return false;
  const widths = tabsOf(list).map((tab) => tab.offsetWidth + GAP);
  return widths.reduce((sum, width) => sum + width, -GAP) > list.clientWidth;
}

/**
 * With one row showing: the active tab comes right after the first when it would be out of
 * sight, and the tabs out of sight are hidden, so the keyboard does not reach them.
 */
function fitRows(list: HTMLElement, open: boolean): void {
  const tabs = tabsOf(list);
  // Their only inline style is the one set below.
  for (const tab of tabs) tab.removeAttribute('style');
  const [first] = tabs;
  if (open || !first) return;
  const below = (tab: HTMLElement) => tab.offsetTop > first.offsetTop;
  const active = tabs.find((tab) => tab.getAttribute('aria-selected') === 'true');
  if (active && below(active)) active.style.order = '-1';
  for (const tab of tabs) if (below(tab)) tab.style.visibility = 'hidden';
}

export interface RootStripProps {
  roots: RootTab[];
  onPick: (path: string) => void;
  initialOpen?: boolean | undefined;
  onOpen?: ((open: boolean) => void) | undefined;
}

export function RootStrip({ roots, onPick, initialOpen, onOpen }: Readonly<RootStripProps>) {
  const ref = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(Boolean(initialOpen));
  const [more, setMore] = useState(false);
  const toggle = () => {
    setOpen(!open);
    onOpen?.(!open);
  };
  useLayoutEffect(() => {
    const list = present(ref.current, 'folders tabs');
    const measure = () => {
      setMore(needsRows(list));
      fitRows(list, open);
    };
    measure();
    if (typeof ResizeObserver === 'undefined') return undefined;
    const observer = new ResizeObserver(measure);
    observer.observe(list);
    return () => observer.disconnect();
  }, [roots, open, more]);
  return (
    <div ref={ref} className={`ws-files-roots${more ? ' has-more' : ''}${more && open ? ' is-open' : ''}`} role="tablist" aria-label="Folders">
      <RootTabs roots={roots} onPick={onPick} />
      {more ? (
        <button type="button" className="ws-files-root ws-files-roots-toggle" aria-expanded={open} onClick={toggle}>
          {open ? 'Show less' : 'Show more'}
        </button>
      ) : null}
    </div>
  );
}
