// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// InsertMenu.tsx — the list of what can be put on the board, filtered by typing; for a widget that shows what exists, the
// things there are, asked to the computer.
import { useEffect, useRef, useState, type KeyboardEvent, type ReactElement } from 'react';
import { WIDGETS, type WidgetId } from '../../../../../shared/src/workboard/widgets/registry';
import type { WidgetChoice } from '../../../../../shared/src/workboard/widgets/requests';
import { insertables, placeWidget } from '../board/commands/insert';
import { useKit, type Kit } from '../board/kit';
import { Icon } from './icons';
import { useClosing } from './Menu';

interface Row {
  key: string;
  section?: string;
  label: string;
  hint?: string;
  icon: string;
  pick: () => void;
}

/** The things of a widget that match, as they are typed. */
function useExisting(kit: Kit, widget: WidgetId | null, query: string): WidgetChoice[] {
  const [found, setFound] = useState<WidgetChoice[]>([]);
  useEffect(() => {
    let isOld = false;
    if (widget) {
      void kit.host.widget(kit.projectId, { widget, do: 'list', query }).then((answer) => {
        if (!isOld) setFound(answer.ok ? (answer.choices ?? []) : []);
      });
    }
    return () => {
      isOld = true;
    };
  }, [kit, widget, query]);
  return widget ? found : [];
}

interface Asked {
  mark: '/' | '@';
  query: string;
  widget: WidgetId | null;
  setWidget: (id: WidgetId) => void;
}

function useRows(kit: Kit, { mark, query, widget, setWidget }: Asked): Row[] {
  const existing = useExisting(kit, widget, query);
  const close = (): void => kit.ui.setState({ popup: null });
  if (widget) {
    const { icon } = WIDGETS[widget];
    return existing.map(({ label, hint, data }) => ({
      key: `${label}\n${hint}`,
      label,
      hint,
      icon,
      pick: () => {
        close();
        placeWidget(kit, widget, data);
      },
    }));
  }
  const wanted = query.trim().toLowerCase();
  return insertables(mark)
    .filter(({ label }) => label.toLowerCase().includes(wanted))
    .map(({ section, label, icon, run, lists }) => ({
      key: label,
      section,
      label,
      icon,
      pick: () => {
        if (lists) {
          setWidget(lists);
          return;
        }
        close();
        kit.focus();
        run?.(kit);
      },
    }));
}

function List({ rows, marked, none }: Readonly<{ rows: readonly Row[]; marked: number; none: string }>): ReactElement {
  const list = useRef<HTMLDivElement>(null);
  useEffect(() => {
    list.current?.querySelector('.is-marked')?.scrollIntoView({ block: 'nearest' });
  }, [marked]);
  if (rows.length === 0) return <p className="wb-faint">{none}</p>;
  return (
    <div className="wb-insert-list" ref={list} role="listbox" aria-label="What to insert">
      {rows.map((row, index) => (
        <div key={row.key}>
          {row.section && row.section !== rows[index - 1]?.section ? <h4>{row.section}</h4> : null}
          <button type="button" role="option" aria-selected={index === marked} className={index === marked ? 'is-marked' : ''} tabIndex={-1} onClick={row.pick}>
            <Icon name={row.icon} size={14} />
            <span>{row.label}</span>
            {row.hint ? <em>{row.hint}</em> : null}
          </button>
        </div>
      ))}
    </div>
  );
}

function placeholderOf(mark: '/' | '@', widget: WidgetId | null): string {
  if (widget) return `Find a ${WIDGETS[widget].title.toLowerCase()}…`;
  return mark === '@' ? 'Find something of the project…' : 'Insert a note, shape, document…';
}

export function InsertMenu({ mark }: Readonly<{ mark: '/' | '@' }>): ReactElement {
  const kit = useKit();
  const [query, setQuery] = useState('');
  const [widget, setWidget] = useState<WidgetId | null>(null);
  const [marked, setMarked] = useState(0);
  const close = useRef(() => kit.ui.setState({ popup: null })).current;
  const node = useClosing(close);
  const input = useRef<HTMLInputElement>(null);
  const choose = (id: WidgetId): void => {
    setWidget(id);
    setQuery('');
    setMarked(0);
    input.current?.focus();
  };
  const rows = useRows(kit, { mark, query, widget, setWidget: choose });
  useEffect(() => input.current?.focus(), []);
  const onKeyDown = (event: KeyboardEvent): void => {
    event.stopPropagation();
    if (event.key === 'Escape') {
      close();
      kit.focus();
    } else if (event.key === 'ArrowDown' || event.key === 'ArrowUp') setMarked((now) => (now + (event.key === 'ArrowDown' ? 1 : -1) + rows.length) % Math.max(1, rows.length));
    else if (event.key === 'Enter') rows[marked]?.pick();
    else return;
    event.preventDefault();
  };
  return (
    <div ref={node} className="wb-insert" role="dialog" aria-label="Insert" onKeyDown={onKeyDown}>
      <label className="wb-insert-field">
        <Icon name="search" size={14} />
        <input
          ref={input}
          value={query}
          aria-label="Insert"
          placeholder={placeholderOf(mark, widget)}
          onChange={(event) => {
            setQuery(event.target.value);
            setMarked(0);
          }}
        />
      </label>
      {/* The lists of files answer once a name is typed. */}
      <List rows={rows} marked={marked} none={widget && !query.trim() ? 'Type a name to find it.' : 'Nothing by that name.'} />
    </div>
  );
}
