// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Sections of rows as one list: a title above each, its sentence under the title, and what it says when it has no row.
import { useState, type ReactNode } from 'react';
import { List, type ListRow } from '../../ui/list';
import { plainText } from '../../ui/plain-text';
import { Message } from '../../ui/state';
import { createCells } from './kept';
import type { Row, Section } from './rows';

export interface Item extends ListRow {
  readonly key: string;
  readonly sectionId: string;
  /** Null for a title or a sentence. */
  readonly row: Row | null;
}

/** A sentence in lines of at most `width` characters, cut between words; a longer word stands alone. */
export function wrap(text: string, width = 90): string[] {
  const lines: string[] = [];
  let line = '';
  for (const word of text.split(' ')) {
    if (line && line.length + word.length + 1 > width) {
      lines.push(line);
      line = word;
    } else line = line ? `${line} ${word}` : word;
  }
  return [...lines, line];
}

/** What a row can hold beside its title: a longer detail would leave the title no room. */
const ROOM = 80;

/** A detail too long for its row, which shows under the list while the cursor is on it; empty for any other. */
export const longDetail = (row: Row): string => (row.detail && row.title.length + row.detail.length > ROOM ? row.detail : '');

// What is said comes from a repository: it is drawn without its control characters and escape sequences.
const said = (section: Section, text: string, id: string): Item[] => wrap(plainText(text)).map((title, i) => ({ key: `${section.id}:${id}:${i}`, sectionId: section.id, row: null, title, indent: 2, tone: 'muted' }));

const shownDetail = (row: Row): string | undefined => (longDetail(row) ? undefined : row.detail && plainText(row.detail));

function itemsOfOne(section: Section): Item[] {
  const title = plainText(section.meta ? `${section.title} (${section.meta})` : section.title);
  const head: Item = { key: section.id, sectionId: section.id, row: null, title, tone: 'accent' };
  const rows = section.rows.map((row): Item => ({ key: `${section.id}/${row.id}`, sectionId: section.id, row, title: plainText(row.title), detail: shownDetail(row), indent: 2 }));
  const note = section.note ? said(section, section.note, 'note') : [];
  const empty = !rows.length && section.empty ? said(section, section.empty, 'empty') : [];
  return [head, ...note, ...rows, ...empty];
}

export const itemsOf = (sections: readonly Section[]): Item[] => sections.flatMap(itemsOfOne);

export interface SectionCursor {
  readonly items: readonly Item[];
  /** The key of the chosen item. */
  readonly key: string | null;
  /** The row the cursor is on; null while it is on none. */
  readonly row: Row | null;
  readonly sectionId: string;
  readonly select: (item: Item) => void;
}

const useChosenRow = createCells<string>();

/** With a `name`, the chosen row is kept under it: a list left for a page opened from it comes back to its row. */
export function useSectionCursor(sections: readonly Section[], name = ''): SectionCursor {
  const items = itemsOf(sections);
  const cell = useChosenRow(name);
  const [key, setKey] = useState<string | null>(() => (name ? (cell.get() ?? null) : null));
  const current = items.find((item) => item.key === key);
  const select = (item: Item): void => {
    if (name) cell.set(item.key);
    setKey(item.key);
  };
  return { items, key, row: current?.row ?? null, sectionId: current?.sectionId ?? '', select };
}

export interface SectionListProps {
  readonly cursor: SectionCursor;
  readonly focused: boolean;
  readonly onOpen?: (row: Row, sectionId: string) => void;
}

export function SectionList({ cursor, focused, onOpen }: SectionListProps): ReactNode {
  const open = (item: Item): void => {
    if (item.row) onOpen?.(item.row, item.sectionId);
  };
  const more = cursor.row ? longDetail(cursor.row) : '';
  return (
    <>
      {/* A title and a sentence are nothing to be on: Enter would do nothing there. */}
      <List items={cursor.items} keyOf={(item) => item.key} row={(item) => item} focused={focused} skips={(item) => item.row === null} selected={cursor.key} onSelect={cursor.select} onOpen={open} />
      {more ? wrap(plainText(more)).map((line, i) => <Message key={i} text={line} />) : null}
    </>
  );
}
