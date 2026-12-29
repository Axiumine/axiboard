// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Search: symbols by name or meaning, or text in the code.
import { useState, type ReactNode } from 'react';
import { useKeys, useShell } from '../../ui/hooks';
import { Message } from '../../ui/state';
import type { Link } from '../../link/link';
import { searchCode, searchSymbols } from './data';
import type { FolderTarget } from './data';
import { FieldLine, useField } from './field';
import type { Section } from './rows';
import { SectionList, useSectionCursor } from './section-list';
import { codeSearchSections, symbolSearchSections } from './sections-code';
import type { TabProps } from './tab-props';
import { useAsked } from './use-actions';
import { useOpenSymbol } from './use-open';

type Kind = 'symbols' | 'code';

async function sectionsFor(link: Link, at: FolderTarget, asked: { kind: Kind; text: string; meaning: boolean }): Promise<Section[]> {
  if (asked.kind === 'code') return codeSearchSections(await searchCode(link, at, asked.text));
  return symbolSearchSections(await searchSymbols(link, at, asked));
}

export function SearchTab({ projectId, folder, focused }: TabProps): ReactNode {
  const { link } = useShell();
  const [kind, setKind] = useState<Kind>('symbols');
  const [meaning, setMeaning] = useState(false);
  const found = useAsked<Section[]>();
  const search = (written: string): void => {
    const text = written.trim();
    if (text) found.ask(() => sectionsFor(link, { projectId, folder: folder.path }, { kind, text, meaning }));
  };
  const field = useField(focused, { label: 'write', onDone: search });
  const listing = focused && !field.writing;
  const swap = (): void => {
    setKind(kind === 'symbols' ? 'code' : 'symbols');
    found.clear();
  };
  useKeys(listing, [
    { key: 'c', label: kind === 'symbols' ? 'search code' : 'search symbols', run: swap },
    { key: 'm', label: 'by meaning', run: () => setMeaning((on) => !on) },
  ]);
  const cursor = useSectionCursor(found.data ?? []);
  const openSymbol = useOpenSymbol(projectId, folder.path);
  const byMeaning = meaning ? 'on' : 'off';
  const how = kind === 'code' ? 'Text in the source' : `Symbols · also by meaning: ${byMeaning}`;
  return (
    <>
      <FieldLine title="Search" field={field} focused={focused} placeholder="Name or words, e.g. parse config" />
      <Message text={found.loading ? 'Searching…' : how} />
      {found.error ? <Message text={found.error} tone="danger" /> : null}
      <SectionList cursor={cursor} focused={listing} onOpen={(row) => (row.qn ? openSymbol(row.qn) : undefined)} />
    </>
  );
}
