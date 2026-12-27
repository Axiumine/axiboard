// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The catalogue beside the grid that is being composed: every widget by the tab it comes from, with a search and a filter.
// A press adds a widget where there is room, and one that is there already is shown in the grid; it can be dragged too. It
// takes one stop of Tab: the arrows go from one widget to the next.
import { useMemo, useRef, useState } from 'react';
import type { KeyboardEvent, ReactElement, RefObject } from 'react';
import type { WidgetId } from '../../../../../shared/src/overview/catalog';
import { findWidgets, TAB_NAMES, type CatalogueGroup } from '../../../../../shared/src/overview/catalogue';
import { WIDGETS } from '../../../../../shared/src/overview/registry';
import type { CatalogEntry } from '../../../../../shared/src/overview/types';
import { Icon } from '../../../ui/Icon';
import { PICONS } from '../../../ui/icons';
import { KIND_ICONS } from '../widget-icons';
import type { DragHandle } from './use-drag';

type RowProps = Readonly<{
  entry: CatalogEntry<WidgetId>;
  isPlaced: boolean;
  /** The one Tab stops at. */
  isStop: boolean;
  drag: DragHandle;
  onPick: (id: string, isPlaced: boolean) => void;
}>;

function Row({ entry: { id, title, about }, isPlaced, isStop, drag, onPick }: RowProps): ReactElement {
  return (
    <li>
      <button
        type="button"
        className={isPlaced ? 'ov-e-pick is-placed' : 'ov-e-pick'}
        data-pick={id}
        tabIndex={isStop ? 0 : -1}
        title={isPlaced ? `${title} is in the Overview: show it` : `Add ${title}`}
        aria-label={isPlaced ? `${title}, in the Overview: show it` : `Add ${title}`}
        aria-description={about}
        onPointerDown={(event) => {
          if (!isPlaced) drag.press(event, id, 'new');
        }}
        onClick={() => {
          if (!drag.isDragClick()) onPick(id, isPlaced);
        }}
      >
        <span className="ov-e-kind">
          <Icon svg={KIND_ICONS[WIDGETS[id].shape]} />
        </span>
        <span className="ov-e-words">
          <span className="ov-e-name">{title}</span>
          <span className="ov-e-about">{about}</span>
        </span>
        <span className="ov-e-mark">
          <Icon svg={isPlaced ? PICONS.check(14) : PICONS.plus(14)} />
        </span>
      </button>
    </li>
  );
}

const picksOf = (list: HTMLElement): HTMLElement[] => [...list.querySelectorAll<HTMLElement>('[data-pick]')];

/** The widget a key goes to from the one at `at`: -1 for the search field over the first one. */
function nextOf(key: string, at: number, count: number): number | null {
  switch (key) {
    case 'ArrowDown':
      return Math.min(count - 1, at + 1);
    case 'ArrowUp':
      return at - 1;
    case 'Home':
      return 0;
    case 'End':
      return count - 1;
    default:
      return null;
  }
}

type SearchProps = Readonly<{
  search: RefObject<HTMLInputElement | null>;
  query: string;
  tab: CatalogueGroup['tab'] | null;
  count: number;
  onQuery: (query: string) => void;
  onTab: (tab: CatalogueGroup['tab'] | null) => void;
  onDown: () => void;
}>;

function Search({ search, query, tab, count, onQuery, onTab, onDown }: SearchProps): ReactElement {
  const onKeyDown = (event: KeyboardEvent): void => {
    if (event.key === 'ArrowDown') {
      event.preventDefault();
      onDown();
    } else if (event.key === 'Escape' && query) {
      // The first Escape is the field's; with nothing in it, it is the editor's.
      event.stopPropagation();
      onQuery('');
    }
  };
  return (
    <div className="ov-e-search">
      <input
        ref={search}
        className="ws-input"
        type="search"
        placeholder="Search widgets"
        aria-label="Search widgets"
        value={query}
        onChange={(event) => {
          onQuery(event.target.value);
        }}
        onKeyDown={onKeyDown}
      />
      <div className="ov-e-filter">
        <select
          className="ws-select"
          aria-label="Tab"
          value={tab ?? ''}
          onChange={(event) => {
            onTab(TAB_NAMES.find(([key]) => key === event.target.value)?.[0] ?? null);
          }}
        >
          <option value="">All tabs</option>
          {TAB_NAMES.map(([key, name]) => (
            <option key={key} value={key}>
              {name}
            </option>
          ))}
        </select>
        <span role="status">{count === 1 ? '1 widget' : `${count} widgets`}</span>
      </div>
    </div>
  );
}

type GroupsProps = Readonly<{
  groups: readonly CatalogueGroup[];
  placed: ReadonlySet<string>;
  stopAt: string | undefined;
  drag: DragHandle;
  onPick: RowProps['onPick'];
}>;

function Groups({ groups, placed, stopAt, drag, onPick }: GroupsProps): ReactElement[] {
  return groups.map(({ tab: key, name, entries }) => (
    <section key={key} aria-label={name}>
      <h4 className="ov-e-group">
        {name}
        <span>{entries.length}</span>
      </h4>
      <ul>
        {entries.map((entry) => (
          <Row key={entry.id} entry={entry} isPlaced={placed.has(entry.id)} isStop={entry.id === stopAt} drag={drag} onPick={onPick} />
        ))}
      </ul>
    </section>
  ));
}

/** The arrows of the list: from one widget to the next, and up into the search from the first one. */
function arrowMoves(list: RefObject<HTMLDivElement | null>, search: RefObject<HTMLInputElement | null>, count: number) {
  const goTo = (at: number): void => {
    const pick = list.current && picksOf(list.current)[at];
    if (pick) pick.focus();
    else if (at < 0) search.current?.focus();
  };
  const onKeyDown = (event: KeyboardEvent<HTMLElement>): void => {
    const at = nextOf(
      event.key,
      picksOf(event.currentTarget).findIndex((pick) => pick === event.target),
      count,
    );
    if (at === null) return;
    event.preventDefault();
    goTo(at);
  };
  return { goTo, onKeyDown };
}

type CatalogueProps = Readonly<{
  /** The widgets that are in the grid. */
  placed: ReadonlySet<string>;
  search: RefObject<HTMLInputElement | null>;
  drag: DragHandle;
  onAdd: (id: string) => void;
  /** Goes to one that is in the grid. */
  onShow: (id: string) => void;
}>;

export function Catalogue({ placed, search, drag, onAdd, onShow }: CatalogueProps): ReactElement {
  const list = useRef<HTMLDivElement>(null);
  const [query, setQuery] = useState('');
  const [tab, setTab] = useState<CatalogueGroup['tab'] | null>(null);
  const [last, setLast] = useState<string>();
  const groups = useMemo(() => findWidgets(query, tab), [query, tab]);
  const ids = groups.flatMap(({ entries }) => entries.map(({ id }) => id));
  const stopAt = ids.find((id) => id === last) ?? ids[0];

  const { goTo, onKeyDown } = arrowMoves(list, search, ids.length);
  const onPick = (id: string, isPlaced: boolean): void => {
    (isPlaced ? onShow : onAdd)(id);
  };
  return (
    <section className={drag.held?.how === 'new' ? 'ov-e-catalogue is-away' : 'ov-e-catalogue'} aria-label="Catalogue of widgets">
      <Search
        search={search}
        query={query}
        tab={tab}
        count={ids.length}
        onQuery={setQuery}
        onTab={setTab}
        onDown={() => {
          goTo(0);
        }}
      />
      <div
        className="ov-e-list"
        ref={list}
        onKeyDown={onKeyDown}
        onFocus={(event) => {
          setLast(event.target.dataset['pick']);
        }}
      >
        <Groups groups={groups} placed={placed} stopAt={stopAt} drag={drag} onPick={onPick} />
        {ids.length ? null : <p className="ov-e-none">No widget with these words.</p>}
      </div>
    </section>
  );
}
