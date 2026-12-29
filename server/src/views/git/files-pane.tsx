// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The files changed between two revisions, and beside them the diff of the one under the cursor.
import { statusLetter } from '@axiboard/shared/git-tree';
import type { FileChange } from '@axiboard/shared/remote/dto-git';
import { useState, type ReactNode } from 'react';
import { useKeys } from '../../ui/hooks';
import { List, type ListRow } from '../../ui/list';
import { Split } from '../../ui/split';
import type { Tone } from '../../ui/tone';
import { RevisionDiff } from './revision-diff';

const TONES: Readonly<Record<FileChange['status'], Tone>> = { modified: 'warning', added: 'ok', untracked: 'ok', deleted: 'danger', renamed: 'accent', conflicted: 'danger' };

/** "+2 −1", each part only when it is not zero. */
export const statText = (file: Pick<FileChange, 'insertions' | 'deletions'>): string => [file.insertions ? `+${file.insertions}` : '', file.deletions ? `−${file.deletions}` : ''].filter(Boolean).join(' ');

const rowOf = (file: FileChange): ListRow => ({
  title: file.oldPath && file.oldPath !== file.path ? `${file.oldPath} → ${file.path}` : file.path,
  detail: statText(file),
  mark: statusLetter(file),
  tone: TONES[file.status],
});

export interface FilesPaneProps {
  readonly id: string;
  readonly folder: string;
  readonly from: string;
  readonly to: string | null;
  readonly files: readonly FileChange[];
  readonly focused: boolean;
  /** What stands above the list of files. */
  readonly head?: ReactNode;
  /** The user leaves. */
  readonly onClose: () => void;
}

export function FilesPane({ files, focused, head, onClose, ...range }: FilesPaneProps): ReactNode {
  const [side, setSide] = useState<'left' | 'right'>('left');
  const [path, setPath] = useState<string | null>(null);
  const [split, setSplit] = useState(false);
  const file = files.find((one) => one.path === path) ?? files[0];
  useKeys(focused, [
    { key: 'escape', label: 'back', run: () => (side === 'right' ? setSide('left') : onClose()) },
    { key: 'left', label: 'files', run: () => setSide('left') },
    { key: 'right', label: 'diff', run: () => setSide('right') },
    { key: 'v', label: 'split', run: () => setSplit(!split) },
  ]);
  const left = (
    <box flexDirection="column" flexGrow={1} minHeight={1}>
      {head}
      <List items={files} keyOf={(one) => one.path} row={rowOf} focused={focused && side === 'left'} onSelect={(one) => setPath(one.path)} onOpen={() => setSide('right')} empty="No files changed" />
    </box>
  );
  const right = file ? <RevisionDiff key={`${range.to}\n${file.path}`} asked={{ ...range, path: file.path }} view={split ? 'split' : 'unified'} focused={focused && side === 'right'} /> : null;
  return <Split side={side} onSide={setSide} ratio={0.45} left={left} right={right} />;
}
