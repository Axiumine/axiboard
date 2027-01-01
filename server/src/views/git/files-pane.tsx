// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The files changed between two revisions, and beside them the diff of the one under the cursor.
import { statusLetter } from '@axiboard/shared/git-tree';
import type { FileChange } from '@axiboard/shared/remote/dto-git';
import { useState, type ReactNode } from 'react';
import { turnDiffLayout } from '../../ui/diff-layout';
import { escapeIsHeld, useKeys, useShell } from '../../ui/hooks';
import { List, type ListRow } from '../../ui/list';
import { Split } from '../../ui/split';
import type { Tone } from '../../ui/tone';
import { FileAtRevision } from './file-at-revision';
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

type Range = Pick<FilesPaneProps, 'id' | 'folder' | 'from' | 'to'>;

/** Which side has the keyboard, and what the right one shows of the file. */
interface View {
  readonly side: 'left' | 'right';
  readonly whole: boolean;
}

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

/** The side of the diff: what changed, or the whole file at the revision that has it. */
function Beside({ file, range, view, focused, onFile }: Readonly<{ file: FileChange; range: Range; view: View; focused: boolean; onFile: (direction: 1 | -1) => void }>): ReactNode {
  // A deleted file is whole only before the change.
  const revision = file.status === 'deleted' ? range.from : range.to;
  if (view.whole && revision !== null) return <FileAtRevision key={`${revision}\n${file.path}`} id={range.id} folder={range.folder} revision={revision} path={file.path} focused={focused} />;
  return <RevisionDiff key={`${range.to}\n${file.path}`} asked={{ ...range, path: file.path }} focused={focused} onFile={onFile} />;
}

function useFilesKeys({ focused, onClose }: FilesPaneProps, view: View, set: (change: Partial<View>) => void): void {
  const { link } = useShell();
  const whole = link.has('get-git-graph-file-at-revision') ? [{ key: 'o', label: view.whole ? 'diff' : 'whole file', run: () => set({ whole: !view.whole }) }] : [];
  // Beside the list the diff takes `v` itself, and Escape while it finds.
  const split = view.side === 'left' ? [{ key: 'v', label: 'split', run: turnDiffLayout }] : [];
  const back = (): void => {
    if (escapeIsHeld()) return;
    if (view.side === 'right') set({ side: 'left' });
    else onClose();
  };
  useKeys(focused, [{ key: 'escape', label: 'back', run: back }, { key: 'left', label: 'files', run: () => set({ side: 'left' }) }, { key: 'right', label: 'diff', run: () => set({ side: 'right' }) }, ...split, ...whole]);
}

export function FilesPane(props: FilesPaneProps): ReactNode {
  const { id, folder, from, to, files, focused, head } = props;
  const [view, setView] = useState<View>({ side: 'left', whole: false });
  const set = (change: Partial<View>): void => setView((was) => ({ ...was, ...change }));
  const [path, setPath] = useState<string | null>(null);
  const file = files.find((one) => one.path === path) ?? files[0];
  useFilesKeys(props, view, set);
  const step = (direction: 1 | -1): void => {
    const next = files.at((files.findIndex((one) => one === file) + direction) % files.length);
    if (next) setPath(next.path);
  };
  const left = (
    <box flexDirection="column" flexGrow={1} minHeight={1}>
      {head}
      <List items={files} keyOf={(one) => one.path} row={rowOf} focused={focused && view.side === 'left'} selected={file?.path} onSelect={(one) => setPath(one.path)} onOpen={() => set({ side: 'right' })} empty="No files changed" />
    </box>
  );
  const right = file ? <Beside file={file} range={{ id, folder, from, to }} view={view} focused={focused && view.side === 'right'} onFile={step} /> : null;
  return <Split side={view.side} onSide={(side) => set({ side })} ratio={0.45} left={left} right={right} />;
}
