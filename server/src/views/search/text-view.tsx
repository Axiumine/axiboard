// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Search and replace across the files of one folder of a project.
import type { ReactNode } from 'react';
import type { KeyBinding, ViewProps, ViewTarget } from '../../ui/contract';
import { useKeys, useShell } from '../../ui/hooks';
import { List, Message } from '../../ui/kit';
import { Folders } from '../files/folders';
import { useFindInFolder } from './find-in-folder';
import { createKept } from '../files/kept';
import { askedForm } from './asked';
import { resultRow } from './result-row';
import { replaceInFiles, type ReplaceScope } from './search-commands';
import { SearchFields, TOGGLES, type SearchField } from './search-form';
import { useSearch, type Search } from './use-search';

type At = SearchField | 'results';

interface PanelState {
  readonly search: Search;
  readonly at: At;
  readonly go: (at: At) => void;
  readonly replacing: boolean;
  readonly showReplace: () => void;
  readonly showGlobs: () => void;
  readonly fields: readonly SearchField[];
  readonly replace: (scope: ReplaceScope) => void;
  readonly close: () => void;
}

function scopeOf(search: Search): ReplaceScope | null {
  const row = search.current;
  if (!row) return null;
  return row.kind === 'file' ? { path: row.file.path } : { path: row.path, match: row.match };
}

function fieldKeys({ search, at, go, fields, showReplace, showGlobs }: PanelState): KeyBinding[] {
  const stops: At[] = [...fields, 'results'];
  const step = (by: number): void => {
    const next = stops[(stops.indexOf(at) + by + stops.length) % stops.length];
    if (next) go(next);
  };
  const keys: KeyBinding[] = [
    { key: 'tab', label: 'next', run: () => step(1) },
    { key: 'shift+tab', run: () => step(-1) },
    { key: 'ctrl+r', label: 'replace', run: showReplace },
    { key: 'ctrl+g', label: 'files to include', run: showGlobs },
  ];
  for (const { key, option } of TOGGLES) keys.push({ key, run: () => search.set({ [option]: !search.form[option] }) });
  return keys;
}

function resultKeys({ search, at, go, replacing, replace, close }: PanelState): KeyBinding[] {
  if (at !== 'results')
    return [
      { key: 'return', label: 'results', run: () => go('results') },
      { key: 'escape', run: () => go('results') },
    ];
  const row = search.current;
  const keys: KeyBinding[] = [
    { key: 'escape', label: 'close', run: close },
    { key: 'space', label: 'fold', run: () => row && search.fold(row.kind === 'file' ? row.file.path : row.path) },
    { key: 'delete', label: 'dismiss', run: () => row && search.dismiss(row) },
  ];
  if (!replacing) return keys;
  const scope = scopeOf(search);
  keys.push({ key: 'r', label: 'replace one', run: () => scope && replace(scope) }, { key: 'shift+a', label: 'replace all', run: () => replace({}) });
  return keys;
}

/** Where the keyboard was, and which fields were open. */
interface Shown {
  readonly at: At;
  readonly replacing: boolean;
  readonly globs: boolean;
}

const useKeptShown = createKept<Shown>();

function usePanel(root: string, target: ViewTarget): PanelState {
  const { link, dialogs, navigation } = useShell();
  const search = useSearch(root, askedForm(target.focusOn));
  const [{ at, replacing, globs }, setShown] = useKeptShown(root, () => ({ at: 'query', replacing: false, globs: false }));
  const fields: SearchField[] = ['query', ...(replacing ? (['replace'] as const) : []), ...(globs ? (['include', 'exclude'] as const) : [])];
  return {
    search,
    at,
    go: (to) => setShown((was) => ({ ...was, at: to })),
    fields,
    replacing,
    showReplace: () => setShown((was) => ({ ...was, replacing: !was.replacing, at: was.replacing ? 'query' : 'replace' })),
    showGlobs: () => setShown((was) => ({ ...was, globs: !was.globs, at: was.globs ? 'query' : 'include' })),
    replace: (scope) => void replaceInFiles({ link, dialogs }, { root, form: search.form, files: search.files, scope }).then((changed) => changed && search.again()),
    close: () => navigation.close(),
  };
}

function Panel({ root, target, focused }: Readonly<{ root: string; target: ViewTarget; focused: boolean }>): ReactNode {
  const { navigation } = useShell();
  const panel = usePanel(root, target);
  const { search, at, replacing } = panel;
  useFindInFolder(target, panel);
  useKeys(focused, [...fieldKeys(panel), ...resultKeys(panel)]);
  return (
    <box flexDirection="column" flexGrow={1} flexShrink={1} flexBasis={0} minHeight={1}>
      <SearchFields form={search.form} set={search.set} fields={panel.fields} at={focused && at !== 'results' ? at : null} />
      <Message text={search.summary} />
      <List
        items={search.rows}
        keyOf={(row) => row.key}
        row={(row) => resultRow(row, search.form, replacing)}
        selected={search.selected}
        onSelect={(row) => search.select(row.key)}
        onOpen={(row) => {
          const place = row.kind === 'file' ? { path: row.file.path } : { path: row.path, line: String(row.match.line) };
          navigation.open('files.editor', { ...target, folder: root, focusOn: place });
        }}
        focused={focused && at === 'results'}
      />
    </box>
  );
}

export function TextSearchView({ target, focused }: ViewProps): ReactNode {
  return (
    <Folders target={target} focused={focused}>
      {(root) => <Panel root={root} target={target} focused={focused} />}
    </Folders>
  );
}
