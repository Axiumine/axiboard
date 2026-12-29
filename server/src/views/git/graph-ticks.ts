// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The commits ticked for Compare (at most four, of one repository), and what the History shows instead of its list.
import { COMPARE_MAX, compareLabel, compareOrder } from '@axiboard/shared/git-compare';
import { commonFolder, plainRow, type RepoRow } from '@axiboard/shared/git-multi-history';
import { useState } from 'react';
import type { Dialogs } from '../../ui/contract';

export type Opened = { readonly kind: 'commit'; readonly folder: string; readonly hash: string } | { readonly kind: 'compare'; readonly folder: string; readonly commits: readonly { hash: string; label: string }[] } | null;

export interface Ticks {
  readonly ticked: ReadonlySet<string>;
  readonly opened: Opened;
  readonly tick: (key: string) => void;
  readonly clear: () => void;
  readonly open: (row: RepoRow) => void;
  readonly close: () => void;
  /** Compares these rows of the history; with none, the ticked ones. */
  readonly compare: (history: readonly RepoRow[], rows?: readonly RepoRow[]) => void;
}

/** The comparison of these rows, oldest first, or why there is none. */
export function comparison(history: readonly RepoRow[], rows: readonly RepoRow[]): Opened | string {
  if (rows.length < 2) return 'Select two commits or more (space), then compare';
  if (rows.length > COMPARE_MAX) return `Compare up to ${COMPARE_MAX} commits`;
  const folder = commonFolder(rows);
  if (!folder) return 'Compare commits of one repository';
  const ordered = compareOrder(
    history,
    rows.map((row) => row.hash),
  ).map((key) => plainRow(history.find((row) => row.hash === key) as RepoRow));
  return { kind: 'compare', folder, commits: ordered.map((row) => ({ hash: row.hash, label: compareLabel(row) })) };
}

export function useTicks(dialogs: Dialogs): Ticks {
  const [ticked, setTicked] = useState<ReadonlySet<string>>(new Set());
  const [opened, setOpened] = useState<Opened>(null);
  return {
    ticked,
    opened,
    tick: (key) =>
      setTicked((was) => {
        const next = new Set(was);
        if (!next.delete(key)) next.add(key);
        return next;
      }),
    clear: () => setTicked(new Set()),
    open: (row) => setOpened({ kind: 'commit', folder: row.folder, hash: row.sha }),
    close: () => setOpened(null),
    compare: (history, rows) => {
      const made = comparison(history, rows ?? history.filter((row) => ticked.has(row.hash)));
      if (typeof made === 'string') dialogs.notice(made, 'error');
      else setOpened(made);
    },
  };
}
