// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The popover of a sidebar section of an open pull request (Reviewers,
// Assignees, Labels): a filter and a checkbox per person or label, from the
// repository's own (gh). It is a menu at the end of the body (a portal, as
// the other menus are), drawn by a root of its own. Closing it hands what is
// chosen to the caller, which saves what changed, as GitHub's sidebar does.
import { StrictMode, useLayoutEffect, useRef, useState } from 'react';
import type { CSSProperties, ReactElement } from 'react';
import { createPortal, flushSync } from 'react-dom';
import { createRoot } from 'react-dom/client';
import { PrdAvatar, PrdLabel } from './conversation';
import { overlayTarget } from '../../ui/overlay-target';
import type { PrLabel } from './conversation';
import { listenOnBothWindows } from '../sidebar/owner-document';

export type PickItem = { id?: string; login?: string; name?: string; avatar?: string | null; color?: string | null; description?: string | null; kind?: string; state?: string };

export type SidePickerOptions = {
  /** 'labels', 'assignees' or 'reviewers'. */
  side: string;
  /** The gear that opened it: a click on it does not close the popover (it toggles it). */
  anchor: HTMLElement;
  /** What is chosen when it opens, by key (a label's or an assignee's id, a reviewer's login). */
  current: Map<string, PickItem>;
  /** The pull request's author, who GitHub takes no review from. */
  author?: string;
  /** The candidates, for what is typed in the filter. */
  read(query: string): Promise<{ ok?: boolean; error?: string; items?: PickItem[] }>;
  /** The popover was closed: what is chosen now. */
  onClose(chosen: Set<string>): unknown;
};

/** The popover open now, if one is. */
let openPicker: { close(): void } | null = null;

/** Closes the popover that is open, if one is (saving what changed); true when there was one. */
export function closeOpenSidePicker(): boolean {
  if (!openPicker) return false;
  openPicker.close();
  return true;
}

function SidePicker({ options, chosen, close }: { options: SidePickerOptions; chosen: Set<string>; close: () => void }): ReactElement {
  const { side, anchor, current, author, read } = options;
  const [items, setItems] = useState<PickItem[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [loaded, setLoaded] = useState(false);
  const menu = useRef<HTMLDivElement>(null);
  // The window it opens in, taken once (ui/overlay-target.ts): a menu goes where the user last pressed.
  const [target] = useState(() => overlayTarget('menu'));
  const search = useRef<HTMLInputElement>(null);
  const request = useRef(0);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const started = useRef(false);
  const alive = useRef(true);
  const keyOf = (item: PickItem): string => (side === 'reviewers' ? item.login : item.id) as string;

  const ask = (query: string): void => {
    const mine = ++request.current;
    void read(query).then((result) => {
      if (mine !== request.current || !alive.current) return;
      setLoaded(true);
      if (!result?.ok) { setError(result?.error || 'Could not be read.'); return; }
      setError(null);
      // GitHub ignores a review asked of the pull request's own author: not offered.
      setItems((result.items || []).filter(item => side !== 'reviewers' || item.login !== author));
    });
  };

  useLayoutEffect(() => {
    alive.current = true;
    const onDown = (e: Event): void => {
      const target = e.target as Node;
      if (!menu.current?.contains(target) && !anchor.contains(target)) close();
    };
    const onKey = (e: KeyboardEvent): void => { if (e.key === 'Escape') { e.stopPropagation(); close(); } };
    const stopDown = listenOnBothWindows('document', 'pointerdown', (e) => onDown(e), { capture: true });
    const stopKey = listenOnBothWindows('document', 'keydown', (e) => onKey(e as KeyboardEvent), { capture: true });
    search.current?.focus();
    // The candidates are asked for once, when it opens.
    if (!started.current) { started.current = true; ask(''); }
    return () => {
      alive.current = false;
      clearTimeout(timer.current);
      stopDown();
      stopKey();
    };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // What is chosen stays listed even when the search does not find it.
  const shown = [...items];
  for (const [key, value] of current) if (chosen.has(key) && !shown.some(i => keyOf(i) === key)) shown.unshift(value);

  let body: ReactElement | ReactElement[];
  if (error) body = <div className="pr-muted is-error">{error}</div>;
  else if (!loaded) body = <div className="pr-muted"><span className="git-loading-dot"></span>Reading…</div>;
  else if (!shown.length) {
    body = <div className="pr-muted">{side === 'reviewers' && !(search.current?.value.trim()) ? 'No one else to ask: GitHub takes no review from the pull request\'s author.' : 'Nothing found.'}</div>;
  } else {
    body = shown.map((item) => {
      const key = keyOf(item);
      return (
        <label key={key} className="pr-filter-option">
          <input
            type="checkbox"
            data-key={key}
            defaultChecked={chosen.has(key)}
            onChange={(e) => { if (e.target.checked) chosen.add(key); else chosen.delete(key); }}
          />
          {side === 'labels'
            ? <PrdLabel label={item as PrLabel} />
            : <>
              <PrdAvatar login={item.login} url={item.avatar} size={16} />
              <span>{item.login}</span>
              {item.name ? <span className="pr-muted">{item.name}</span> : null}
            </>}
        </label>
      );
    });
  }

  const rect = anchor.getBoundingClientRect();
  const style: CSSProperties = {
    position: 'fixed',
    top: `${Math.min(rect.bottom + 4, window.innerHeight - 320)}px`,
    left: `${Math.max(8, Math.min(rect.right - 260, window.innerWidth - 268))}px`,
  };
  return createPortal(
    <div className="ctx-menu pr-side-menu" data-react-owned="" style={style} ref={menu}>
      <input
        type="text"
        className="pr-side-search"
        placeholder={side === 'labels' ? 'Filter labels' : 'Type a name'}
        aria-label="Filter"
        spellCheck={false}
        ref={search}
        onInput={(e) => {
          const value = e.currentTarget.value.trim();
          clearTimeout(timer.current);
          timer.current = setTimeout(() => ask(value), 250);
        }}
      />
      <div className="pr-side-options">{body}</div>
    </div>,
    target.body,
  );
}

/** Opens the popover of a sidebar section, before returning. */
export function openPrSidePicker(options: SidePickerOptions): void {
  const chosen = new Set(options.current.keys());
  const root = createRoot(document.createDocumentFragment());
  let closed = false;
  const handle = {
    close: (): void => {
      if (closed) return;
      closed = true;
      if (openPicker === handle) openPicker = null;
      flushSync(() => root.unmount());
      void options.onClose(chosen);
    },
  };
  openPicker = handle;
  flushSync(() => root.render(<StrictMode><SidePicker options={options} chosen={chosen} close={handle.close} /></StrictMode>));
}
