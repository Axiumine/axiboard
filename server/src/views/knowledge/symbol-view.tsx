// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A symbol of a folder's code graph: who calls it and what it calls beside its code.
import { useState, type ReactNode } from 'react';
import type { ViewProps, ViewTarget } from '../../ui/contract';
import { CodeText } from '../../ui/code-text';
import { useKeys, useLoaded, useShell } from '../../ui/hooks';
import { Split } from '../../ui/split';
import { Message, State } from '../../ui/state';
import type { Link } from '../../link/link';
import { readStatus, readSymbol } from './data';
import type { SymbolRead } from './data';
import { shownFolder } from './gate';
import { SectionList, useSectionCursor } from './section-list';
import { choiceSections, neighbourSections, snippetLines, snippetPlace } from './sections-code';
import type { Snippet } from '@axiboard/shared/knowledge-model';
import { openNamed } from './rows';
import { folderOf, projectOf } from '../../ui/target';

interface Read {
  readonly folder: string;
  readonly symbol: SymbolRead;
}

async function readTarget(link: Link, target: ViewTarget, name: string): Promise<Read> {
  const projectId = projectOf(target);
  const folder = target.folder ?? shownFolder(await readStatus(link, projectId), undefined)?.path;
  if (!folder) throw new Error('This project has no folder to index yet.');
  return { folder, symbol: await readSymbol(link, { projectId, folder }, name) };
}

interface PageProps {
  readonly focused: boolean;
  readonly open: (name: string) => void;
}

function Choosing({ symbol, focused, open }: PageProps & { symbol: Extract<SymbolRead, { kind: 'choices' }> }): ReactNode {
  const cursor = useSectionCursor(choiceSections(symbol.choices, symbol.message));
  return <SectionList cursor={cursor} focused={focused} onOpen={openNamed(open)} />;
}

function Code({ snippet, focused, open }: PageProps & { snippet: Snippet }): ReactNode {
  const [side, setSide] = useState<'left' | 'right'>('left');
  const cursor = useSectionCursor(neighbourSections(snippet));
  useKeys(focused, [{ key: 'tab', label: side === 'left' ? 'code' : 'calls', run: () => setSide(side === 'left' ? 'right' : 'left') }]);
  const list = <SectionList cursor={cursor} focused={focused && side === 'left'} onOpen={openNamed(open)} />;
  const code = <CodeText content={snippetLines(snippet).join('\n')} path={snippet.file ?? undefined} focused={focused && side === 'right'} lineNumbers={false} />;
  return (
    <>
      <Message text={`${[snippet.label, snippet.name].filter(Boolean).join(' ')} · ${snippetPlace(snippet)}`} tone="text" />
      <Split left={list} right={code} side={side} onSide={setSide} />
    </>
  );
}

export function SymbolView({ target, focused }: ViewProps): ReactNode {
  const { navigation } = useShell();
  const name = target.focusOn?.name ?? '';
  const key = `knowledge-symbol:${projectOf(target)}:${folderOf(target)}:${name}`;
  const read = useLoaded(key, (link) => readTarget(link, target, name), ['knowledge-changed']);
  if (!name) return <Message text="Pick a symbol in Node Knowledge." />;
  return (
    <State of={read}>
      {({ folder, symbol }) => {
        const open = (next: string): void => navigation.open('knowledge.symbol', { ...target, folder, focusOn: { name: next } });
        if (symbol.kind === 'choices') return <Choosing symbol={symbol} focused={focused} open={open} />;
        return <Code key={name} snippet={symbol.snippet} focused={focused} open={open} />;
      }}
    </State>
  );
}
