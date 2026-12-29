// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Trace: who calls a function and what it calls, as lists.
import { useState, type ReactNode } from 'react';
import { TRACE_MODES } from '@axiboard/shared/knowledge-model';
import { useKeys, useShell } from '../../ui/hooks';
import { Message } from '../../ui/state';
import { traceSymbol } from './data';
import type { Traced } from './data';
import { FieldLine, useField } from './field';
import type { Row, Section } from './rows';
import { SectionList, useSectionCursor } from './section-list';
import { choiceSections, traceSections } from './sections-code';
import type { TabProps } from './tab-props';
import { useAsked, useRun } from './use-actions';
import { useOpenSymbol } from './use-open';

function sectionsOf(traced: Traced | undefined): Section[] {
  if (!traced) return [];
  return traced.kind === 'choices' ? choiceSections(traced.choices) : traceSections(traced.sides);
}

// Empty for a mode with no hint.
const MODES = TRACE_MODES.map((m) => ({ id: m.id, title: m.label, detail: [m.hint].join('') }));

export function TraceTab({ projectId, folder, focused }: TabProps): ReactNode {
  const { link, dialogs } = useShell();
  const [mode, setMode] = useState('calls');
  const traced = useAsked<Traced>();
  const trace = (written: string): void => {
    const name = written.trim();
    if (name) traced.ask(() => traceSymbol(link, { projectId, folder: folder.path }, { name, mode }));
  };
  const field = useField(focused, { label: 'write', onDone: trace });
  const listing = focused && !field.writing;
  const cursor = useSectionCursor(sectionsOf(traced.data));
  const run = useRun();
  const pickMode = (): void =>
    run(async () => {
      const picked = await dialogs.pick({ title: 'What to follow', choices: MODES, initial: mode });
      if (picked !== null) setMode(picked);
    });
  const from = (name: string): void => {
    field.setValue(name);
    trace(name);
  };
  useKeys(listing, [
    { key: 'm', label: 'what to follow', run: pickMode },
    { key: 't', label: 'trace from here', run: () => from(cursor.row?.qn ?? '') },
  ]);
  const openSymbol = useOpenSymbol(projectId, folder.path);
  const open = (row: Row, sectionId: string): void => {
    if (!row.qn) return;
    if (sectionId === 'choices') from(row.qn);
    else openSymbol(row.qn);
  };
  const label = MODES.filter((m) => m.id === mode)
    .map((m) => m.title)
    .join('');
  return (
    <>
      <FieldLine title="Function" field={field} focused={focused} placeholder="function name" />
      <Message text={traced.loading ? 'Tracing…' : `Follows: ${label}`} />
      {traced.error ? <Message text={traced.error} tone="danger" /> : null}
      <SectionList cursor={cursor} focused={listing} onOpen={open} />
    </>
  );
}
