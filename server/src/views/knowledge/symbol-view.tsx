// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A symbol of a folder's code graph: who calls it, what it calls and the outline of its file beside its code.
import { useState, type ReactNode } from 'react';
import type { Snippet } from '@axiboard/shared/knowledge-model';
import type { ViewProps, ViewTarget } from '../../ui/contract';
import { CodeText } from '../../ui/code-text';
import { useKeys, useLoaded, useShell } from '../../ui/hooks';
import { plainText } from '../../ui/plain-text';
import { Split } from '../../ui/split';
import { Message, State } from '../../ui/state';
import type { Link } from '../../link/link';
import { readStatus, readSymbol } from './data';
import type { SymbolRead } from './data';
import { shownFolder } from './gate';
import { createCells, keptData } from './kept';
import { openNamed } from './rows';
import { SectionList, useSectionCursor } from './section-list';
import { choiceSections, neighbourSections, outlineSections, snippetLines, snippetPlace } from './sections-code';
import { openInFiles } from './use-open';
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

const useKeptSymbol = createCells<Read>();

interface PageProps {
  readonly focused: boolean;
  readonly open: (name: string) => void;
}

function Choosing({ symbol, focused, open }: PageProps & { symbol: Extract<SymbolRead, { kind: 'choices' }> }): ReactNode {
  const cursor = useSectionCursor(choiceSections(symbol.choices, symbol.message));
  return <SectionList cursor={cursor} focused={focused} onOpen={openNamed(open)} />;
}

interface CodeProps extends PageProps {
  readonly symbol: Extract<SymbolRead, { kind: 'snippet' }>;
  readonly projectId: string;
  readonly folder: string;
}

/** Trace from the symbol, and its file in Files at its first line. */
function useSymbolKeys(focused: boolean, snippet: Snippet, at: { projectId: string; folder: string }): void {
  const { navigation } = useShell();
  const { qn, name, file, start } = snippet;
  const path = file ?? '';
  useKeys(focused, [
    { key: 't', label: qn ? 'trace' : '', run: () => (qn ? navigation.open('knowledge.graph', { ...at, focusOn: { tab: 'trace', name: qn, label: name } }) : undefined) },
    { key: 'o', label: path ? 'open in Files' : '', run: () => openInFiles(navigation, at, path, Number(start)) },
  ]);
}

function Code({ symbol, projectId, folder, focused, open }: CodeProps): ReactNode {
  const { snippet, outline } = symbol;
  const [side, setSide] = useState<'left' | 'right'>('left');
  const cursor = useSectionCursor([...neighbourSections(snippet), ...outlineSections(outline, snippet.qn)], `symbol\n${folder}\n${snippet.qn}`);
  useKeys(focused, [{ key: 'tab', label: side === 'left' ? 'code' : 'calls', run: () => setSide(side === 'left' ? 'right' : 'left') }]);
  useSymbolKeys(focused, snippet, { projectId, folder });
  const list = <SectionList cursor={cursor} focused={focused && side === 'left'} onOpen={openNamed(open)} />;
  const code = <CodeText content={snippetLines(snippet).join('\n')} path={snippet.file ?? undefined} focused={focused && side === 'right'} lineNumbers={false} />;
  return (
    <>
      <Message text={plainText(`${[snippet.label, snippet.name].filter(Boolean).join(' ')} · ${snippetPlace(snippet)}`)} tone="text" />
      <Split left={list} right={code} side={side} onSide={setSide} />
    </>
  );
}

export function SymbolView({ target, focused }: ViewProps): ReactNode {
  const { navigation } = useShell();
  const name = target.focusOn?.name ?? '';
  const key = `knowledge-symbol:${projectOf(target)}:${folderOf(target)}:${name}`;
  const kept = useKeptSymbol(key);
  const loaded = useLoaded(key, (link) => readTarget(link, target, name), ['knowledge-changed']);
  const read = { ...loaded, data: keptData(kept, loaded.data), error: loaded.error && plainText(loaded.error) };
  if (!name) return <Message text="Pick a symbol in Node Knowledge." />;
  return (
    <State of={read}>
      {({ folder, symbol }) => {
        const open = (next: string): void => navigation.open('knowledge.symbol', { ...target, folder, focusOn: { name: next } });
        if (symbol.kind === 'choices') return <Choosing symbol={symbol} focused={focused} open={open} />;
        return <Code key={name} symbol={symbol} projectId={projectOf(target)} folder={folder} focused={focused} open={open} />;
      }}
    </State>
  );
}
