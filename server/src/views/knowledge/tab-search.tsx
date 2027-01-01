// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Search: symbols by name, words or meaning, filtered by kind, name and file; or text in the code.
import type { ReactNode } from 'react';
import { nothingToSearch, SYMBOL_KINDS } from '@axiboard/shared/knowledge-ask';
import { useKeys, useShell } from '../../ui/hooks';
import { Message } from '../../ui/state';
import { createKept } from '../files/kept';
import { ignoredFocus } from '../search/asked';
import { search } from './data';
import type { Asked, SearchPage } from './data';
import { FieldLine, useField, type Written } from './field';
import { useRequest } from './kept';
import type { Row } from './rows';
import { SectionList, useSectionCursor, wrap } from './section-list';
import { searchSections } from './sections-code';
import type { TabProps } from './tab-props';
import { createAsks, useAsked, useRun } from './use-actions';
import { useOpenRow } from './use-open';

const EMPTY: Asked = { kind: 'symbols', query: '', label: '', meaning: false, namePattern: '', filePattern: '', regex: false };
const START = 'Search the graph by name or words (“parse config”), by meaning, or the source text itself.';

const useKeptForm = createKept<Asked>();
const useKeptFound = createAsks<SearchPage>();

/** The form and its results, both kept: what asks for a page, the first or the next one. */
function useSearchForm({ projectId, folder, focusOn }: TabProps) {
  const { link } = useShell();
  const key = `${projectId}\n${folder.path}`;
  const [form, keep] = useKeptForm(key, () => EMPTY);
  const found = useAsked(useKeptFound(key));
  const run = (asked: Asked, prev: SearchPage | null): void => {
    if (nothingToSearch(asked)) found.clear();
    else found.ask(() => search(link, { projectId, folder: folder.path }, asked, prev));
  };
  const change = (patch: Partial<Asked>): void => keep((was) => ({ ...was, ...patch }));
  // The symbols of a file, asked from Files.
  useRequest(focusOn, 'search', ({ files }) => {
    if (!files) return;
    const asked = { ...EMPTY, filePattern: files };
    change(asked);
    run(asked, null);
  });
  return { key, form, change, found, run };
}

type Searching = ReturnType<typeof useSearchForm>;

function useSearchFields(focused: boolean, { form, change, run }: Searching) {
  const done = (): void => run(form, null);
  const symbols = focused && form.kind === 'symbols';
  const query = useField(focused, { key: '/', label: 'write', value: form.query, change: (value) => change({ query: value }), done });
  const name = useField(symbols, { key: 'n', label: 'name regex', value: form.namePattern, change: (namePattern) => change({ namePattern }), done });
  const files = useField(focused, { key: 'e', label: 'files', value: form.filePattern, change: (filePattern) => change({ filePattern }), done });
  return { query, name, files, listing: focused && ![query, name, files].some((field) => field.writing) };
}

const OTHER = { symbols: 'code', code: 'symbols' } as const;
const SWAP = { symbols: 'search code', code: 'search symbols' } as const;

function useSearchKeys(listing: boolean, { form, change, found, run }: Searching): void {
  const { dialogs } = useShell();
  const task = useRun();
  const swap = (): void => {
    const kind = OTHER[form.kind];
    change({ kind });
    if (form.query.trim()) run({ ...form, kind }, null);
    else found.clear();
  };
  const pickKind = (): void =>
    task(async () => {
      const choices = SYMBOL_KINDS.map((kind) => ({ id: `kind:${kind}`, title: kind || 'Any kind' }));
      const picked = await dialogs.pick({ title: 'Kind', choices, initial: `kind:${form.label}` });
      if (picked !== null) change({ label: picked.slice('kind:'.length) });
    });
  const code = form.kind === 'code';
  useKeys(listing, [
    { key: 'c', label: SWAP[form.kind], run: swap },
    { key: 'r', label: 'search', run: () => run(form, null) },
    { key: 'y', label: code ? '' : 'kind', run: () => (code ? undefined : pickKind()) },
    { key: 'm', label: code ? '' : 'by meaning', run: () => change({ meaning: !form.meaning }) },
    { key: 'x', label: code ? 'regular expression' : '', run: () => change({ regex: !form.regex }) },
  ]);
}

const onOff = (on: boolean): string => (on ? 'on' : 'off');

function howText({ kind, label, meaning, regex }: Asked): string {
  return kind === 'code' ? `Text in the source · regular expression: ${onOff(regex)}` : `Symbols · kind: ${label || 'Any kind'} · by meaning: ${onOff(meaning)}`;
}

interface FieldsProps {
  readonly fields: ReturnType<typeof useSearchFields>;
  readonly form: Asked;
  readonly focused: boolean;
}

const shows = (field: Written): boolean => field.writing || !!field.value;

function Fields({ fields, form, focused }: FieldsProps): ReactNode {
  const hint = form.kind === 'code' ? 'Text in the source' : 'Name or words, e.g. parse config';
  return (
    <>
      <FieldLine title="Search" field={fields.query} focused={focused} placeholder={hint} />
      {form.kind === 'symbols' && shows(fields.name) ? <FieldLine title="Name" field={fields.name} focused={focused} placeholder="name regex" /> : null}
      {shows(fields.files) ? <FieldLine title="Files" field={fields.files} focused={focused} placeholder="files, e.g. src/**/*.ts" /> : null}
    </>
  );
}

export function SearchTab(props: TabProps): ReactNode {
  const { projectId, folder, focused } = props;
  const { navigation } = useShell();
  const searching = useSearchForm(props);
  const { form, found, run, key } = searching;
  const fields = useSearchFields(focused, searching);
  useSearchKeys(fields.listing, searching);
  const page = found.data ?? null;
  const cursor = useSectionCursor(page ? searchSections(page) : [], `search\n${key}`);
  const openRow = useOpenRow(projectId, folder.path);
  /** The same search over the files the graph leaves out, in Files. */
  const ignored = ({ query, regex, filePattern }: Asked): void => navigation.open('search.text', { projectId, folder: folder.path, focusOn: ignoredFocus({ query: query.trim(), isRegex: regex, include: filePattern.trim() }) });
  // Both rows are of the page shown: they ask what it was asked, not what is written since.
  const open = (row: Row): void => {
    if (row.act === 'more' && page) run(page.asked, page);
    else if (row.act === 'ignored' && page) ignored(page.asked);
    else openRow(row);
  };
  return (
    <>
      <Fields fields={fields} form={form} focused={focused} />
      <Message text={found.loading ? 'Searching…' : howText(form)} />
      {found.error ? <Message text={found.error} tone="danger" /> : null}
      {!page && !found.loading ? wrap(START).map((line) => <Message key={line} text={line} />) : null}
      <SectionList cursor={cursor} focused={fields.listing} onOpen={open} />
    </>
  );
}
