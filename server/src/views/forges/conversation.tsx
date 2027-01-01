// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A conversation as a terminal shows it: the entries as a list, and the one under the cursor in full below. Enter offers
// what can be done with it; tab gives the keyboard to its text.
import { useEffect, useState, type ReactNode } from 'react';
import { useKeys } from '../../ui/hooks';
import { List, MarkdownText, Message, plainText, type ListRow } from '../../ui/kit';

export interface Entry {
  readonly key: string;
  readonly row: ListRow;
  /** What the entry says in full, as Markdown. */
  readonly body: string;
}

export interface ConversationProps<E extends Entry> {
  /** Says when a message is being read, whose keys are then the text's alone. */
  readonly onReading?: ((reading: boolean) => void) | undefined;
  readonly entries: readonly E[];
  readonly focused: boolean;
  /** Lines over the list: what the thing is and where it stands. */
  readonly facts?: readonly string[] | undefined;
  readonly onOpen: (entry: E) => void;
  /** The entry under the cursor, for the keys of the page. */
  readonly onSelect?: ((entry: E) => void) | undefined;
  readonly empty?: string | undefined;
}

/** An entry's row is made of others' words: drawn as text alone. */
const plainRow = ({ title, detail, ...row }: ListRow): ListRow => ({ ...row, title: plainText(title), ...(detail ? { detail: plainText(detail) } : {}) });

export function Conversation<E extends Entry>({ entries, focused, facts = [], onOpen, onSelect, onReading, empty = 'Nothing here yet' }: ConversationProps<E>): ReactNode {
  const [reading, setReading] = useState(false);
  useEffect(() => {
    onReading?.(reading);
    return () => onReading?.(false);
  }, [reading, onReading]);
  const [selected, setSelected] = useState<string>();
  const entry = entries.find((one) => one.key === selected) ?? entries[0];
  useKeys(focused, [{ key: 'tab', label: reading ? 'the list' : 'read', run: () => setReading((was) => !was) }]);
  const select = (next: E): void => {
    setSelected(next.key);
    onSelect?.(next);
  };
  return (
    <box flexDirection="column" flexGrow={1} flexShrink={1} flexBasis={0} minHeight={1}>
      {facts.map((fact) => (
        <Message key={fact} text={plainText(fact)} />
      ))}
      <box flexDirection="column" flexGrow={2} flexShrink={1} flexBasis={0} minHeight={3}>
        <List items={entries} keyOf={(one) => one.key} row={(one) => plainRow(one.row)} focused={focused && !reading} onSelect={select} onOpen={onOpen} empty={empty} />
      </box>
      <box flexDirection="column" flexGrow={3} flexShrink={1} flexBasis={0} minHeight={3} border={['top']}>
        {entry ? <MarkdownText key={entry.key} content={plainText(entry.body)} focused={focused && reading} /> : null}
      </box>
    </box>
  );
}
