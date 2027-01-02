// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The search of one folder: the form, the results, what was dismissed or folded.
import { useState } from 'react';
import { dismissFile, dismissMatch, EMPTY_SEARCH, NO_DISMISSED, resultRows, searchOpts, summaryText, visibleFiles, type Dismissed, type ResultRow, type SearchFile, type SearchForm } from '@axiboard/shared/file-search';
import type { SearchResult } from '@axiboard/shared/remote/dto-files';
import type { Link } from '../../link/link';
import { useLoaded } from '../../ui/hooks';
import { createKept } from '../files/kept';
import { act } from '../../ui/kit';
import { searchIgnored } from './asked';
import { useDebounced } from './use-debounced';

const PAUSE_MS = 350;

export interface Search {
  readonly form: SearchForm;
  readonly set: (change: Partial<SearchForm>) => void;
  readonly files: SearchFile[];
  readonly rows: ResultRow[];
  /** What the line above the results says. */
  readonly summary: string;
  readonly selected: string | null;
  readonly current: ResultRow | null;
  readonly select: (key: string) => void;
  readonly fold: (path: string) => void;
  readonly dismiss: (row: ResultRow) => void;
  readonly again: () => void;
}

function summaryOf(state: { asked: boolean; loading: boolean; error: string | null; files: SearchFile[]; limitHit: boolean }): string {
  if (state.error) return state.error;
  if (!state.asked) return 'Type to search.';
  return state.loading ? 'Searching…' : summaryText(state.files, state.limitHit);
}

/** What was dismissed or folded belongs to the results it was done on. */
function useOfResults<T>(key: string, empty: T): [T, (next: (was: T) => T) => void] {
  const [state, setState] = useState<{ key: string; value: T }>({ key, value: empty });
  const value = state.key === key ? state.value : empty;
  return [value, (next) => setState((was) => ({ key, value: next(was.key === key ? was.value : empty) }))];
}

const NONE: ReadonlySet<string> = new Set();

type Options = NonNullable<ReturnType<typeof searchOpts>>;

const filesMatching = (link: Link, root: string, options: Options): Promise<SearchResult> => (options.includeIgnored ? searchIgnored(link, root, options) : act(link, 'search-project-files', root, options));

const useKeptForm = createKept<SearchForm>();
const useKeptRow = createKept<string | null>();

export function useSearch(root: string, first: Partial<SearchForm>): Search {
  const key = [root, JSON.stringify(first)].join('\n');
  const [form, setForm] = useKeptForm(key, () => ({ ...EMPTY_SEARCH, ...first }));
  const [selected, keep] = useKeptRow(key, () => null);
  const select = (row: string): void => keep(() => row);
  const later = useDebounced(form, PAUSE_MS);
  const options = searchOpts(later);
  const settled = JSON.stringify(options);
  const found = useLoaded(`${root}\n${settled}`, async (link): Promise<SearchResult | null> => (options ? await filesMatching(link, root, options) : null));
  const [dismissed, dismissedTo] = useOfResults<Dismissed>(settled, NO_DISMISSED);
  const [folded, foldedTo] = useOfResults<ReadonlySet<string>>(settled, NONE);
  const files = visibleFiles(found.data?.files ?? [], dismissed);
  const rows = resultRows(files, folded);
  return {
    form,
    set: (change) => setForm((was) => ({ ...was, ...change })),
    files,
    rows,
    summary: summaryOf({ asked: !!form.query, loading: found.loading || settled !== JSON.stringify(searchOpts(form)), error: found.error, files, limitHit: !!found.data?.limitHit }),
    selected,
    current: rows.find((row) => row.key === selected) ?? rows[0] ?? null,
    select,
    fold: (path) =>
      foldedTo((was) => {
        const next = new Set(was);
        if (!next.delete(path)) next.add(path);
        return next;
      }),
    dismiss: (row) => dismissedTo((was) => (row.kind === 'file' ? dismissFile(was, row.file.path) : dismissMatch(was, row.path, row.match))),
    again: found.reload,
  };
}
