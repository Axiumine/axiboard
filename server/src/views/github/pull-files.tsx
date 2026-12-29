// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Changed files and their diffs, of a pull request or of one of its commits. Every diff starts closed: enter opens one,
// space marks a file of the pull request as viewed.
import { useState, type ReactNode } from 'react';
import type { RepoRef } from '@axiboard/shared/issues-model';
import { needsTextDiff, noPatchText, fileLetter } from '@axiboard/shared/pulls-list-model';
import type { FileDiffAnswer, PullRequestFile } from '@axiboard/shared/remote/dto-review';
import { useKeys, useLoaded, useShell } from '../../ui/hooks';
import { DiffView, List, Message, State, type ListRow, type Tone } from '../../ui/kit';
import { withRemote } from '../forges/repo';
import { answered, plural } from '../forges/text';

/** Where a file's text is read from when GitHub gave no patch: the pull request, or one of its commits. */
export type DiffOf = { readonly number: number } | { readonly sha: string };

const gitDiff = (file: PullRequestFile, patch: string): string => `--- a/${file.oldPath ?? file.path}\n+++ b/${file.path}\n${patch}`;

function Read({ file, repo, of, focused }: Readonly<{ file: PullRequestFile; repo: RepoRef; of: DiffOf; focused: boolean }>): ReactNode {
  const read = useLoaded<FileDiffAnswer>(`diff ${file.path}`, async (link) => answered(await link.request('get-pull-request-file-diff', repo.projectId, repo.folder, withRemote(repo, { ...of, path: file.path, oldPath: file.oldPath, status: file.status })), 'The file could not be read.'));
  return <State of={read}>{(answer) => (answer.patch ? <DiffView diff={gitDiff(file, answer.patch)} path={file.path} focused={focused} /> : <Message text={noPatchText(file, answer)} />)}</State>;
}

/** One file's diff. */
export function FileDiff({ file, repo, of, focused }: Readonly<{ file: PullRequestFile; repo: RepoRef; of: DiffOf; focused: boolean }>): ReactNode {
  const { link } = useShell();
  if (file.patch) return <DiffView diff={gitDiff(file, file.patch)} path={file.path} focused={focused} />;
  if (needsTextDiff(file) && link.has('get-pull-request-file-diff')) return <Read file={file} repo={repo} of={of} focused={focused} />;
  return <Message text={noPatchText(file)} />;
}

export interface FilesProps {
  readonly files: readonly PullRequestFile[];
  readonly focused: boolean;
  readonly onOpen: (file: PullRequestFile) => void;
  /** The files marked as viewed, of a pull request; space turns one on or off. */
  readonly viewed?: Readonly<Record<string, 'VIEWED' | 'DISMISSED'>> | undefined;
  readonly onViewed?: ((file: PullRequestFile, viewed: boolean) => void) | undefined;
}

const VIEWED = { VIEWED: 'viewed', DISMISSED: 'viewed, changed since' };

const TONES: Record<PullRequestFile['status'], Tone> = { added: 'ok', deleted: 'danger', modified: 'warning', renamed: 'warning' };

const rowOf = (file: PullRequestFile, state: 'VIEWED' | 'DISMISSED' | undefined): ListRow => ({
  mark: fileLetter(file),
  tone: TONES[file.status],
  title: file.oldPath && file.oldPath !== file.path ? `${file.oldPath} → ${file.path}` : file.path,
  detail: [`+${file.insertions} -${file.deletions}`, state ? VIEWED[state] : ''].filter(Boolean).join(' · '),
});

export function Files({ files, focused, onOpen, viewed = {}, onViewed }: FilesProps): ReactNode {
  const [selected, setSelected] = useState<PullRequestFile>();
  const file = selected ?? files[0];
  useKeys(focused, onViewed && file ? [{ key: 'space', label: 'viewed', run: () => onViewed(file, viewed[file.path] !== 'VIEWED') }] : []);
  return (
    <>
      <Message text={plural(files.length, 'file')} />
      <List items={files} keyOf={(one) => one.path} row={(one) => rowOf(one, viewed[one.path])} focused={focused} onSelect={setSelected} onOpen={onOpen} filterable empty="No files changed." />
    </>
  );
}
