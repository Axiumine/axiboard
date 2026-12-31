// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The popover of a sidebar section of an open pull request (Reviewers,
// Assignees, Labels): a filter and a checkbox per person or label, from the
// repository's own (gh). It is a menu at the end of the body (a portal, as
// the other menus are), drawn by a root of its own. Closing it hands what is
// chosen to the caller, which saves what changed, as GitHub's sidebar does.
import { nodeOf } from '../../ui/event-target';
import { StrictMode, useLayoutEffect, useRef, useState } from 'react';
import type { CSSProperties, ReactElement, RefObject } from 'react';
import { createPortal, flushSync } from 'react-dom';
import { createRoot } from 'react-dom/client';
import { PrdAvatar, PrdLabel } from './conversation';
import { overlayTarget } from '../../ui/overlay-target';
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
  /** The candidates, for what is typed in the filter; a call that gave no answer resolves with nothing. */
  read: (query: string) => Promise<{ ok?: boolean; error?: string; items?: PickItem[] } | null | undefined>;
  /** The popover was closed: what is chosen now. */
  onClose: (chosen: Set<string>) => unknown;
};

/** The popover open now, if one is. */
let openPicker: { close(): void } | null = null;

/** Closes the popover that is open, if one is (saving what changed); true when there was one. */
export function closeOpenSidePicker(): boolean {
  if (!openPicker) return false;
  openPicker.close();
  return true;
}

type Candidates = { items: PickItem[]; error: string | null; loaded: boolean; filter: (value: string) => void };

/** The candidates for what is typed in the filter: asked for when the popover opens, then 250 ms after the last key. */
function useCandidates({ side, author, read }: SidePickerOptions): Candidates {
  const [items, setItems] = useState<PickItem[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [loaded, setLoaded] = useState(false);
  const request = useRef(0);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const started = useRef(false);
  const alive = useRef(true);

  const ask = (query: string): void => {
    const mine = ++request.current;
    void read(query).then((result) => {
      if (mine !== request.current || !alive.current) return;
      setLoaded(true);
      if (!result?.ok) {
        setError(result?.error || 'Could not be read.');
        return;
      }
      setError(null);
      // GitHub ignores a review asked of the pull request's own author: not offered.
      setItems((result.items || []).filter((item) => side !== 'reviewers' || item.login !== author));
    });
  };

  useLayoutEffect(() => {
    alive.current = true;
    // The candidates are asked for once, when it opens.
    if (!started.current) {
      started.current = true;
      ask('');
    }
    return () => {
      alive.current = false;
      clearTimeout(timer.current);
    };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps -- once, when the picker opens

  const filter = (value: string): void => {
    clearTimeout(timer.current);
    timer.current = setTimeout(() => ask(value), 250);
  };
  return { items, error, loaded, filter };
}

type Dismiss = { menu: RefObject<HTMLDivElement | null>; search: RefObject<HTMLInputElement | null> };

/** A click outside (but on the gear) or Escape closes the popover; the filter has the cursor when it opens. */
function useDismiss(anchor: HTMLElement, close: () => void): Dismiss {
  const menu = useRef<HTMLDivElement>(null);
  const search = useRef<HTMLInputElement>(null);
  useLayoutEffect(() => {
    const onDown = (e: Event): void => {
      const target = nodeOf(e.target);
      if (!menu.current?.contains(target) && !anchor.contains(target)) close();
    };
    const onKey = (e: Event): void => {
      if ('key' in e && e.key === 'Escape') {
        e.stopPropagation();
        close();
      }
    };
    const stopDown = listenOnBothWindows('document', 'pointerdown', (e) => onDown(e), { capture: true });
    const stopKey = listenOnBothWindows('document', 'keydown', (e) => onKey(e), { capture: true });
    search.current?.focus();
    return () => {
      stopDown();
      stopKey();
    };
    // Neither changes while the popover is open.
  }, [anchor, close]);
  return { menu, search };
}

/** One person or label, with its checkbox. */
function PickOption({ side, id, item, chosen }: Readonly<{ side: string; id: string; item: PickItem; chosen: Set<string> }>): ReactElement {
  return (
    <label className="pr-filter-option">
      <input
        type="checkbox"
        data-key={id}
        defaultChecked={chosen.has(id)}
        onChange={(e) => {
          if (e.target.checked) chosen.add(id);
          else chosen.delete(id);
        }}
      />
      {side === 'labels' ? (
        <PrdLabel label={item} />
      ) : (
        <>
          <PrdAvatar login={item.login} url={item.avatar} size={16} />
          <span>{item.login}</span>
          {item.name ? <span className="pr-muted">{item.name}</span> : null}
        </>
      )}
    </label>
  );
}

type PickListProps = Readonly<{
  options: SidePickerOptions;
  chosen: Set<string>;
  candidates: Candidates;
  search: RefObject<HTMLInputElement | null>;
}>;

/** The candidates, or why none is listed. */
function PickList({ options, chosen, candidates, search }: PickListProps): ReactElement {
  const { side, current } = options;
  const { items, error, loaded } = candidates;
  const keyOf = (item: PickItem): string => String(side === 'reviewers' ? item.login : item.id);

  // What is chosen stays listed even when the search does not find it.
  const shown = [...items];
  for (const [key, value] of current) if (chosen.has(key) && !shown.some((i) => keyOf(i) === key)) shown.unshift(value);

  if (error) return <div className="pr-muted is-error">{error}</div>;
  if (!loaded)
    return (
      <div className="pr-muted">
        <span className="git-loading-dot"></span>Reading…
      </div>
    );
  if (!shown.length) {
    return <div className="pr-muted">{side === 'reviewers' && !search.current?.value.trim() ? "No one else to ask: GitHub takes no review from the pull request's author." : 'Nothing found.'}</div>;
  }
  return (
    <>
      {shown.map((item) => {
        const key = keyOf(item);
        return <PickOption key={key} side={side} id={key} item={item} chosen={chosen} />;
      })}
    </>
  );
}

/** Under the gear that opened it, kept inside the window. */
function menuStyle(anchor: HTMLElement): CSSProperties {
  const rect = anchor.getBoundingClientRect();
  return {
    position: 'fixed',
    top: `${Math.min(rect.bottom + 4, window.innerHeight - 320)}px`,
    left: `${Math.max(8, Math.min(rect.right - 260, window.innerWidth - 268))}px`,
  };
}

function SidePicker({ options, chosen, close }: { options: SidePickerOptions; chosen: Set<string>; close: () => void }): ReactElement {
  const { side, anchor } = options;
  // The window it opens in, taken once (ui/overlay-target.ts): a menu goes where the user last pressed.
  const [target] = useState(() => overlayTarget('menu'));
  const { menu, search } = useDismiss(anchor, close);
  const candidates = useCandidates(options);
  return createPortal(
    <div className="ctx-menu pr-side-menu" data-react-owned="" style={menuStyle(anchor)} ref={menu}>
      <input type="text" className="pr-side-search" placeholder={side === 'labels' ? 'Filter labels' : 'Type a name'} aria-label="Filter" spellCheck={false} ref={search} onInput={(e) => candidates.filter(e.currentTarget.value.trim())} />
      <div className="pr-side-options">
        <PickList options={options} chosen={chosen} candidates={candidates} search={search} />
      </div>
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
  flushSync(() =>
    root.render(
      <StrictMode>
        <SidePicker options={options} chosen={chosen} close={handle.close} />
      </StrictMode>,
    ),
  );
}
