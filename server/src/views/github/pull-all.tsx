// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Every difference of a pull request, or of one of its commits, on one page. GitHub leaves some files with no patch:
// their text is read when they are opened.
import type { RepoRef } from '@axiboard/shared/issues-model';
import { needsTextDiff, noPatchText } from '@axiboard/shared/pulls-list-model';
import type { PullRequestFile } from '@axiboard/shared/remote/dto-review';
import type { ReactNode } from 'react';
import type { Link } from '../../link/link';
import { useShell } from '../../ui/hooks';
import { AllDiffs, wholeDiff, type DiffFile, type Marks, type ReadPatch } from '../forges/all-diffs';
import { withRemote } from '../forges/repo';
import { answered } from '../forges/text';
import type { DiffOf } from './pull-files';

async function readPatch(link: Link, repo: RepoRef, of: DiffOf, file: PullRequestFile): Promise<ReadPatch> {
  const asked = withRemote(repo, { ...of, path: file.path, oldPath: file.oldPath, status: file.status });
  const answer = answered(await link.request('get-pull-request-file-diff', repo.projectId, repo.folder, asked), 'The file could not be read.');
  return { patch: answer.patch ?? '', note: noPatchText(file, answer) };
}

export interface AllFilesProps {
  readonly files: readonly PullRequestFile[];
  readonly repo: RepoRef;
  readonly of: DiffOf;
  readonly focused: boolean;
  readonly marks?: Marks | undefined;
  readonly onText: (diff: string) => void;
}

export function AllFiles({ files, repo, of, focused, marks, onText }: AllFilesProps): ReactNode {
  const { link } = useShell();
  const shown: DiffFile[] = files.map((file) => ({
    path: file.path,
    oldPath: file.oldPath ?? file.path,
    patch: file.patch ?? '',
    insertions: file.insertions,
    deletions: file.deletions,
    note: noPatchText(file),
    read: needsTextDiff(file) && link.has('get-pull-request-file-diff') ? () => readPatch(link, repo, of, file) : null,
  }));
  return <AllDiffs files={shown} focused={focused} marks={marks} onText={() => onText(wholeDiff(shown))} />;
}
