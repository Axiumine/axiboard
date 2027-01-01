// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The other open requests that change the same files as the one on screen: a line on its page, then the list of them
// with the shared files. Nothing is shown while there is nothing to say: none shared, the setting off, a failed read.
import { overlapHeadline } from '@axiboard/shared/pull-conflicts-model';
import type { RepoRef } from '@axiboard/shared/issues-model';
import type { ReactNode } from 'react';
import type { Overlap, Overlaps } from '../../../../src/common/pr-overlap';
import { useLoaded } from '../../ui/hooks';
import { List, Message, plainText, type ListRow } from '../../ui/kit';
import { plural } from './text';

type Forge = 'github' | 'gitlab';

const WORDS: Readonly<Record<Forge, { noun: string; sign: string }>> = { github: { noun: 'pull request', sign: '#' }, gitlab: { noun: 'merge request', sign: '!' } };

export interface OverlapAsked {
  readonly ref: RepoRef;
  readonly forge: Forge;
  readonly number: number;
  /** Only an open request is compared. */
  readonly open: boolean;
}

/** The requests that share files, once read; null while there is nothing to say. */
export function useOverlap({ ref, forge, number, open }: OverlapAsked): Overlaps | null {
  const loaded = useLoaded(`overlap ${ref.folder} ${ref.remote ?? ''} ${forge} ${number} ${open}`, async (link) => {
    if (!open) return null;
    const answer = await link.computer('get-overlapping-pulls', ref.projectId, ref.folder, { forge, remote: ref.remote, number });
    return answer && 'items' in answer && answer.items.length ? answer : null;
  });
  return loaded.data ?? null;
}

export const overlapLine = (found: Overlaps, forge: Forge): string => overlapHeadline(found.items.length, WORDS[forge].noun);

interface Row {
  readonly key: string;
  readonly item: Overlap;
  /** A shared file, or the request itself. */
  readonly path: string | null;
}

const rowsOf = (items: readonly Overlap[]): Row[] => items.flatMap((item) => [{ key: String(item.number), item, path: null }, ...item.files.map((path) => ({ key: `${item.number} ${path}`, item, path }))]);

const listRow = ({ item, path }: Row, sign: string): ListRow => (path === null ? { title: `${sign}${item.number} ${plainText(item.title)}`, detail: plural(item.files.length, 'shared file') } : { title: plainText(path), indent: 2, tone: 'muted' });

export function OverlapPage({ found, forge, focused, onOpen }: Readonly<{ found: Overlaps; forge: Forge; focused: boolean; onOpen: (number: number) => void }>): ReactNode {
  const { noun, sign } = WORDS[forge];
  return (
    <box flexDirection="column" flexGrow={1} flexShrink={1} flexBasis={0} minHeight={1}>
      <Message text={overlapLine(found, forge)} tone="text" />
      <List items={rowsOf(found.items)} keyOf={(row) => row.key} row={(row) => listRow(row, sign)} focused={focused} onOpen={(row) => onOpen(row.item.number)} filterable />
      {found.incomplete ? <Message text={`Not every open ${noun} and file was compared.`} tone="warning" /> : null}
    </box>
  );
}
