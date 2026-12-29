// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A commit of the History opened: who, when, its message, and the files it changed with their diffs.
import type { CommitInfo } from '@axiboard/shared/remote/dto-git';
import type { ReactNode } from 'react';
import { useKeys, useLoaded } from '../../ui/hooks';
import { State } from '../../ui/state';
import { useTheme } from '../../ui/theme';
import { FilesPane } from './files-pane';

/** What a root commit is compared with, as on the desktop. */
export const EMPTY_TREE = '4b825dc642cb6eb9a060e54bf8d69288fbee4904';
/** A long message is cut: the files need the room. */
const BODY_LINES = 8;

const when = (date: string): string => new Date(date).toLocaleString('en-GB');

function CommitFields({ commit }: Readonly<{ commit: CommitInfo }>): ReactNode {
  const theme = useTheme();
  const parents = commit.parents.length ? commit.parents.map((parent) => parent.slice(0, 10)).join(', ') : 'none (root commit)';
  const committed = commit.commitDate && commit.commitDate !== commit.authorDate ? ` (committed ${when(commit.commitDate)})` : '';
  const body = commit.body.trim().split('\n').slice(0, BODY_LINES).join('\n');
  return (
    <box flexDirection="column" flexShrink={0}>
      <text fg={theme.accent}>{commit.hash}</text>
      <text fg={theme.muted}>{`Parents: ${parents}`}</text>
      <text fg={theme.muted}>{`${commit.authorName} <${commit.authorEmail}> · committer ${commit.committerName}`}</text>
      <text fg={theme.muted}>{`${when(commit.authorDate)}${committed}`}</text>
      <text fg={theme.text}>
        <b>{commit.subject}</b>
      </text>
      {body ? <text fg={theme.text}>{body}</text> : null}
    </box>
  );
}

export interface CommitDetailsProps {
  readonly id: string;
  readonly folder: string;
  readonly hash: string;
  readonly focused: boolean;
  readonly onClose: () => void;
}

export function CommitDetails({ id, folder, hash, focused, onClose }: CommitDetailsProps): ReactNode {
  const loaded = useLoaded(`git-commit:${id}\n${folder}\n${hash}`, async (link) => {
    const answer = await link.request('get-git-graph-commit-detail', id, folder, hash);
    if (answer.error || !answer.commit) throw new Error(answer.error ?? 'Could not load the details');
    return { commit: answer.commit, files: answer.files ?? [] };
  });
  useKeys(focused && loaded.data === undefined, [{ key: 'escape', label: 'back', run: onClose }]);
  return <State of={loaded}>{({ commit, files }) => <FilesPane id={id} folder={folder} from={commit.parents[0] ?? EMPTY_TREE} to={commit.hash} files={files} focused={focused} head={<CommitFields commit={commit} />} onClose={onClose} />}</State>;
}
