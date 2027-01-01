// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Trace: who calls a function and what it calls, as a graph opened one step at a time or as two lists; and the import of
// call paths seen while the program ran.
import { useState, type ReactNode } from 'react';
import { traceLayout } from '@axiboard/shared/knowledge-model';
import { useKeys, useShell } from '../../ui/hooks';
import { plainText } from '../../ui/plain-text';
import { Message } from '../../ui/state';
import { createKept } from '../files/kept';
import { pickFile } from '../agents/file-pick';
import { importTraces } from './actions';
import { traceStep, traceSymbol } from './data';
import type { TraceAsked, Traced } from './data';
import { FieldLine, useField } from './field';
import { useRequest } from './kept';
import { openNamed } from './rows';
import type { Row, Section } from './rows';
import { SectionList, useSectionCursor, wrap } from './section-list';
import { choiceSections, rawSections, traceSections, treeSections } from './sections-code';
import type { TabProps } from './tab-props';
import { askDepth, askDirection, askMode, expanded, howTraced } from './trace-options';
import { createAsks, useAsked, useRun } from './use-actions';
import { useOpenRow } from './use-open';

const EMPTY: TraceAsked = { name: '', label: '', mode: 'calls', direction: 'both', depth: 3, tests: false, show: 'graph' };
const START = 'Trace a function: who calls it, what it calls, and how risky a change to each one is. Open one from Search with Trace, or type its name.';

const useKeptForm = createKept<TraceAsked>();
const useKeptTraced = createAsks<Traced>();

function sectionsOf(traced: Traced, { direction }: TraceAsked): Section[] {
  if (traced.kind === 'choices') return choiceSections(traced.choices, traced.message);
  if (traced.raw) return rawSections(traced.raw);
  return traced.tree ? treeSections(traced.tree, direction) : traceSections(traced.sides, direction);
}

function useTrace({ projectId, folder, focusOn }: TabProps) {
  const { link } = useShell();
  const at = { projectId, folder: folder.path };
  const key = `${projectId}\n${folder.path}`;
  const [form, keep] = useKeptForm(key, () => EMPTY);
  const traced = useAsked(useKeptTraced(key));
  const run = (asked: TraceAsked): void => {
    const name = asked.name.trim();
    if (name) traced.ask(() => traceSymbol(link, at, { ...asked, name }));
  };
  const change = (patch: Partial<TraceAsked>): void => keep((was) => ({ ...was, ...patch }));
  /** Traces another function, with the same options. */
  const from = (name: string, label: string): void => {
    change({ name, label });
    run({ ...form, name, label });
  };
  useRequest(focusOn, 'trace', ({ name, label = '' }) => {
    if (name) from(name, label);
  });
  return { at, key, form, change, traced, run, from };
}

type Tracing = ReturnType<typeof useTrace>;

/** Enter: a node marked + opens its next step, a choice is traced, anything else opens its page. */
function useOpen({ projectId, folder }: TabProps, { at, form, traced, from }: Tracing): (row: Row) => void {
  const { link } = useShell();
  const task = useRun();
  const openRow = useOpenRow(projectId, folder.path);
  const { data } = traced;
  const nodes = data?.kind === 'found' && data.tree ? traceLayout(data.tree).nodes : [];
  return (row) => {
    const closed = nodes.find((node) => node.id === row.id && node.expandable);
    if (closed && data)
      task(async () => {
        const next = await traceStep(link, at, form, closed);
        traced.put((was) => expanded(was, data, closed.id, next));
      });
    else if (data?.kind === 'choices') openNamed((name) => from(name, ''))(row);
    else openRow(row);
  };
}

function useOptionKeys(listing: boolean, { form, change, run }: Tracing): void {
  const { dialogs } = useShell();
  const task = useRun();
  const ask = (question: typeof askMode) => (): void => task(async () => change(await question(dialogs, form)));
  const list = form.show === 'list';
  const other = list ? 'graph' : 'list';
  const show = (): void => {
    change({ show: other });
    run({ ...form, show: other });
  };
  useKeys(listing, [
    { key: 'm', label: 'what to follow', run: ask(askMode) },
    { key: 'd', label: 'direction', run: ask(askDirection) },
    { key: 's', label: other, run: show },
    { key: 'n', label: list ? 'steps' : '', run: list ? ask(askDepth) : () => undefined },
    { key: 'x', label: 'tests', run: () => change({ tests: !form.tests }) },
    { key: 'r', label: 'trace', run: () => run(form) },
  ]);
}

/** Traces from a row, reads a symbol's code, imports runtime traces; what the import recorded. */
function useRowKeys(listing: boolean, row: Row | null, { at, from }: Tracing, open: (row: Row) => void): string {
  const { link, dialogs } = useShell();
  const task = useRun();
  const [imported, setImported] = useState('');
  const load = (): void =>
    task(async () => {
      const file = await pickFile(link, dialogs, 'Import runtime traces');
      if (file !== null) setImported(plainText(await importTraces(link, at, file)));
    });
  const qn = row?.qn ?? '';
  const named = qn ? row : null;
  useKeys(listing, [
    { key: 't', label: qn ? 'trace from here' : '', run: () => (qn ? from(qn, '') : undefined) },
    { key: 'o', label: qn ? 'read code' : '', run: () => (named ? open(named) : undefined) },
    { key: 'i', label: 'import traces', run: load },
  ]);
  return imported;
}

export function TraceTab(props: TabProps): ReactNode {
  const { projectId, folder, focused } = props;
  const tracing = useTrace(props);
  const { form, change, traced, run, key } = tracing;
  const field = useField(focused, { key: '/', label: 'write', value: form.name, change: (name) => change({ name, label: '' }), done: () => run(form) });
  const listing = focused && !field.writing;
  useOptionKeys(listing, tracing);
  const cursor = useSectionCursor(traced.data ? sectionsOf(traced.data, form) : [], `trace\n${key}`);
  const open = useOpen(props, tracing);
  const imported = useRowKeys(listing, cursor.row, tracing, useOpenRow(projectId, folder.path));
  return (
    <>
      <FieldLine title="Function" field={field} focused={focused} placeholder="function name or qualified name" />
      <Message text={traced.loading ? 'Tracing…' : howTraced(form)} />
      {imported ? wrap(imported).map((line) => <Message key={line} text={line} />) : null}
      {traced.error ? <Message text={traced.error} tone="danger" /> : null}
      {!traced.data && !traced.loading ? wrap(START).map((line) => <Message key={line} text={line} />) : null}
      <SectionList cursor={cursor} focused={listing} onOpen={open} />
    </>
  );
}
