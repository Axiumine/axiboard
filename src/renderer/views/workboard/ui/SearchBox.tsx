// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// SearchBox.tsx — finding words on the board: Enter goes to the next element that has them, Shift+Enter to the one before.
import { useEffect, useRef, useState, type KeyboardEvent, type ReactElement } from 'react';
import { plainText } from '../../../../../shared/src/workboard/rich';
import type { BoardElement } from '../../../../../shared/src/workboard/types';
import { useKit, type Kit } from '../board/kit';
import { titleOf } from '../board/model/names';
import { select } from '../board/session/select';
import { Button } from './Button';

function wordsOf(element: BoardElement, kit: Kit): string {
  const text = element.kind === 'sticky' || element.kind === 'text' || element.kind === 'shape' ? element.props.text : undefined;
  return [titleOf(element, kit.store.doc.get), text ? plainText(text) : '', element.alt ?? '', element.kind === 'connector' ? (element.props.label?.text ?? '') : ''].join(' ').toLowerCase();
}

const counter = (index: number, count: number): string => `${count === 0 ? 0 : Math.max(0, index) + 1}/${count}`;

export function SearchBox(): ReactElement {
  const kit = useKit();
  const [query, setQuery] = useState('');
  const [index, setIndex] = useState(0);
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => input.current?.focus(), []);
  const wanted = query.trim().toLowerCase();
  const hits = wanted ? kit.store.doc.all().filter((element) => element.kind !== 'group' && wordsOf(element, kit).includes(wanted)) : [];
  const show = (at: number): void => {
    const next = (at + hits.length) % Math.max(1, hits.length);
    setIndex(next);
    const found = hits[next];
    if (!found) return;
    select(kit, [found.id]);
    kit.engine.fit([found.id], { margin: 160, most: Math.max(kit.engine.view.z, 0.5) });
  };
  const close = (): void => {
    kit.ui.setState({ popup: null });
    kit.focus();
  };
  const onKeyDown = (event: KeyboardEvent): void => {
    event.stopPropagation();
    if (event.key === 'Escape') close();
    else if (event.key === 'Enter') show(index + (event.shiftKey ? -1 : 1));
    else return;
    event.preventDefault();
  };
  return (
    <div className="wb-float wb-search" role="search" onKeyDown={onKeyDown}>
      <input
        ref={input}
        value={query}
        aria-label="Search this board"
        placeholder="Search this board"
        onChange={(event) => {
          setQuery(event.target.value);
          setIndex(-1);
        }}
      />
      <span className="wb-faint" aria-live="polite">
        {wanted ? counter(index, hits.length) : ''}
      </span>
      <Button icon="close" label="Close search" size={14} onClick={close} />
    </div>
  );
}
