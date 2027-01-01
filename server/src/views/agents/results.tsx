// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What each version of the instructions did, from what the computer already keeps of its sessions.
import type { VersionResults } from '@axiboard/shared/agent-trials';
import { costText, RESULT_HEADS, RESULTS_NOTE } from '@axiboard/shared/agents-words-overview';
import type { ReactNode } from 'react';
import { useKeys, useLoaded } from '../../ui/hooks';
import { Message, Scroll } from '../../ui/kit';
import { CHANGES, request } from './data';

/** The versions shown before "r": the latest ones. */
const FEW = 4;

const WIDTHS = RESULT_HEADS.map((head) => head.length + 2);

const line = (cells: readonly (string | number)[]): string => cells.map((cell, at) => String(cell).padEnd(Number(WIDTHS[at]))).join('');

const rowOf = (row: VersionResults): string => line([row.revision, row.sessions, row.files, row.merged, row.closed, costText(row)]);

export interface ResultsProps {
  readonly id: string;
  readonly focused: boolean;
  /** Every version, not only the latest: they then take the whole room and scroll. */
  readonly all: boolean;
  readonly onAll: (all: boolean) => void;
}

export function Results({ id, focused, all, onAll }: ResultsProps): ReactNode {
  const loaded = useLoaded(`agent-results:${id}`, (link) => request(link, 'get-agent-results', id), CHANGES);
  const rows = loaded.data ?? [];
  useKeys(focused, rows.length > FEW ? [{ key: 'r', label: all ? 'fewer versions' : 'all versions', run: () => onAll(!all) }] : []);
  if (!rows.length) return null;
  const shown = all ? rows : rows.slice(0, FEW);
  const table = (
    <>
      <Message text="Results by version of the instructions" tone="accent" />
      <Message text={line(RESULT_HEADS)} />
      {shown.map((row) => (
        <Message key={row.revision} text={rowOf(row)} tone="text" />
      ))}
      <Message text={shown.length < rows.length ? `${rows.length - shown.length} older: r shows them. ${RESULTS_NOTE}` : RESULTS_NOTE} />
    </>
  );
  if (all) return <Scroll focused={focused}>{table}</Scroll>;
  return (
    <box flexDirection="column" flexShrink={0}>
      {table}
    </box>
  );
}
