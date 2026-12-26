// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The children of #sessions-bar, a project's Sessions tab's bar (sessions-tab.ts
// owns the element and its state): the Chat / Terminal / Cards switch, Add to split, the
// Cards' search field, Sort, Reverse order, "Filter & view" with its count, Re-sort, the slot
// the session in focus's buttons move into, and "Stop N running". The markup is
// the legacy SESSIONS_BAR_HTML's; what refreshSessionsBar used to set on it
// (active, aria-pressed, disabled, the count, Stop's text) comes in as props.
// The Sort's value is not a prop: refreshSessionsBar sets it, as before, only
// while the list is not in focus.
import { useLayoutEffect, useRef, type MouseEvent, type ChangeEvent } from 'react';

export type SessionsTabMode = 'chat' | 'terminal' | 'cards';

/** What the bar shows. `null` where the legacy bar had not been refreshed yet (no attribute). */
export interface SessionsBarState {
  /** The view on screen, once refreshSessionsBar has run with a project. */
  mode: SessionsTabMode | null;
  /** The Sort's choices (SessionViewModel.sortChoices(true)), when it was there when the bar was built. */
  sortChoices: ReadonlyArray<readonly [string, string]> | null;
  addDisabled: boolean;
  /** Why Chat is not there for what is in focus (a plain terminal session has no chat), or null when it is. */
  chatDisabledReason: string | null;
  /** Reverse order is on (ascending). */
  dirAsc: boolean;
  /** "Filter & view" is open: its popover shows. */
  viewOpen: boolean;
  badgeHidden: boolean;
  badgeText: string;
  stopHidden: boolean;
  stopText: string;
}

export const initialSessionsBarState = (sortChoices: SessionsBarState['sortChoices']): SessionsBarState => ({
  mode: null,
  sortChoices,
  addDisabled: false,
  chatDisabledReason: null,
  dirAsc: false,
  viewOpen: false,
  badgeHidden: true,
  badgeText: '',
  stopHidden: true,
  stopText: '',
});

export interface SessionsBarActions {
  /** A click in the switch (on a button or between them). */
  onSegClick: (e: MouseEvent<HTMLDivElement>) => void;
  onAdd: (anchor: HTMLButtonElement) => void;
  onSort: (value: string) => void;
  onDir: () => void;
  onView: (anchor: HTMLButtonElement) => void;
  onResort: () => void;
  onStop: () => void;
}

/** The search of the project's cards: what is searched now, and a new query. */
export interface CardsSearchActions {
  read: () => string;
  type: (query: string) => void;
}

function SegButton({ mode, current, title, label, disabled }: Readonly<{ mode: SessionsTabMode; current: SessionsTabMode | null; title: string; label: string; disabled?: boolean }>) {
  const on = current === mode;
  return (
    <button
      type="button"
      data-mode={mode}
      title={title}
      disabled={disabled || undefined}
      className={on ? 'active' : undefined}
      aria-pressed={current === null ? undefined : on}
    >
      {label}
    </button>
  );
}

/** The search of the cards, always in sight. The bar is drawn again as the page changes: the field then says what is searched. */
function CardsSearch({ search }: Readonly<{ search: CardsSearchActions | undefined }>) {
  const field = useRef<HTMLInputElement>(null);
  useLayoutEffect(() => {
    const input = field.current;
    if (input && input.ownerDocument.activeElement !== input) input.value = search?.read() ?? '';
  });
  return (
    <input
      ref={field}
      type="search"
      className="ax-search"
      placeholder="Search sessions..."
      aria-label="Search sessions"
      spellCheck={false}
      autoComplete="off"
      onChange={e => search?.type(e.target.value)}
    />
  );
}

function AddToSplit({ disabled, onAdd }: Readonly<{ disabled: boolean; onAdd: SessionsBarActions['onAdd'] }>) {
  return (
    <div className="ax-tools ax-split-tools">
      <button
        type="button"
        className="ax-btn ax-add"
        title="Put another open session of the project beside the one in focus"
        disabled={disabled}
        onClick={e => onAdd(e.currentTarget)}
      >
        + Add to split
      </button>
    </div>
  );
}

interface ToolsProps {
  state: SessionsBarState;
  actions: SessionsBarActions;
  search: CardsSearchActions | undefined;
}

/** What the cards' view has in the bar: the search, the sort, "Filter & view" and Re-sort. */
function CardsTools({ state, actions, search }: Readonly<ToolsProps>) {
  return (
    <div className="ax-tools ax-cards-tools">
      <CardsSearch search={search} />
      <select
        className="session-filter-select ax-sort"
        aria-label="Sort by"
        title="Sort the cards"
        onChange={(e: ChangeEvent<HTMLSelectElement>) => actions.onSort(e.target.value)}
      >
        {(state.sortChoices || []).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
      </select>
      <button
        type="button"
        className={state.dirAsc ? 'ax-icon-btn ax-dir active' : 'ax-icon-btn ax-dir'}
        title="Reverse order"
        aria-label="Reverse order"
        aria-pressed={state.dirAsc}
        onClick={actions.onDir}
      >
        {'↑↓'}
      </button>
      <button
        type="button"
        className={state.viewOpen ? 'ax-btn ax-view active' : 'ax-btn ax-view'}
        aria-haspopup="dialog"
        aria-expanded={state.viewOpen}
        title="Filters, groups and layout of the cards"
        onClick={e => actions.onView(e.currentTarget)}
      >
        Filter &amp; view<span className="ax-badge" hidden={state.badgeHidden}>{state.badgeText}</span>
      </button>
      <button type="button" className="ax-btn ax-resort" title="Put the cards in the chosen order" onClick={actions.onResort}>Re-sort</button>
    </div>
  );
}

export function SessionsBar({ state, actions, search }: Readonly<{ state: SessionsBarState; actions: SessionsBarActions; search?: CardsSearchActions }>) {
  return (
    <>
      <div className="ax-seg" role="group" aria-label="Show the sessions as" onClick={actions.onSegClick}>
        <SegButton
          mode="chat"
          current={state.mode}
          title={state.chatDisabledReason || 'The conversation of the session in focus, as a chat'}
          label="Chat"
          disabled={!!state.chatDisabledReason}
        />
        <SegButton mode="terminal" current={state.mode} title="The terminal of the session in focus, with the sessions split beside it" label="Terminal" />
        <SegButton mode="cards" current={state.mode} title="Every session of the project as a card, as in the Session Overview" label="Cards" />
      </div>
      <AddToSplit disabled={state.addDisabled} onAdd={actions.onAdd} />
      <CardsTools state={state} actions={actions} search={search} />
      <span className="ax-spacer"></span>
      <div className="ax-session-tools" aria-label="The session in focus"></div>
      <button type="button" className="ax-btn ax-stop" title="Stop the project's running sessions" hidden={state.stopHidden} onClick={actions.onStop}>
        {state.stopText}
      </button>
    </>
  );
}

/** The "Filter & view" popover's one child: the overview's panel goes in it (showOverviewPanelIn). */
export function SessionsViewPopover({ panelRef }: Readonly<{ panelRef: (el: HTMLDivElement | null) => void }>) {
  return <div className="ovp-in-bar" ref={panelRef}></div>;
}
