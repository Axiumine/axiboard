// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Commits tab, by the day they were made, with the hash and the address of one to copy, and the files of one commit.
import { useState, type ReactNode } from 'react';
import type { RepoRef } from '@axiboard/shared/issues-model';
import { commitDays } from '@axiboard/shared/pulls-detail-model';
import type { PullRequestCommit, PullRequestFile } from '@axiboard/shared/remote/dto-review';
import { useCopy } from '../../ui/clipboard';
import { useKeys, useLoaded, useShell } from '../../ui/hooks';
import { List, plainText, State, type ListRow } from '../../ui/kit';
import { withRemote } from '../forges/repo';
import { answered, joined } from '../forges/text';
import { copyAddress } from './pull-actions';
import { Files } from './pull-files';

const rowOf = (day: string, commit: PullRequestCommit): ListRow => ({
  title: `${commit.short} ${plainText(commit.headline)}`,
  detail: joined(plainText(commit.author), day, commit.checks && `checks ${commit.checks.toLowerCase()}`),
});

interface Row {
  readonly day: string;
  readonly commit: PullRequestCommit;
}

interface ListedProps {
  readonly commits: readonly PullRequestCommit[];
  readonly focused: boolean;
  readonly onOpen: (commit: PullRequestCommit) => void;
}

function Listed({ commits, focused, onOpen }: ListedProps): ReactNode {
  const { dialogs } = useShell();
  const copy = useCopy();
  const rows: Row[] = commitDays([...commits]).flatMap(({ day, commits: list }) => list.map((commit) => ({ day, commit })));
  const [selected, setSelected] = useState<string>();
  const at = Math.max(
    0,
    rows.findIndex((row) => row.commit.oid === selected),
  );
  const here = rows.slice(at, at + 1);
  const keys = here.flatMap(({ commit }) => [
    { key: 'y', label: 'copy hash', run: () => copy(commit.oid) },
    { key: 'shift+y', label: 'copy address', run: () => copyAddress({ copy, dialogs }, commit) },
  ]);
  useKeys(focused, keys);
  return <List items={rows} keyOf={(row) => row.commit.oid} row={(row) => rowOf(row.day, row.commit)} focused={focused} onSelect={(row) => setSelected(row.commit.oid)} onOpen={(row) => onOpen(row.commit)} filterable empty="No commits." />;
}

export function PullCommits({ repo, number, focused, onOpen }: Readonly<{ repo: RepoRef; number: number; focused: boolean; onOpen: (commit: PullRequestCommit) => void }>): ReactNode {
  const commits = useLoaded(`commits ${number}`, async (link) => answered(await link.request('get-pull-request-commits', repo.projectId, repo.folder, withRemote(repo, { number })), 'The commits could not be read.'));
  return <State of={commits}>{(answer) => <Listed commits={answer.commits ?? []} focused={focused} onOpen={onOpen} />}</State>;
}

interface CommitFilesProps {
  readonly repo: RepoRef;
  readonly sha: string;
  readonly focused: boolean;
  readonly onOpen: (file: PullRequestFile, files: readonly PullRequestFile[]) => void;
  readonly onAll?: ((files: readonly PullRequestFile[]) => void) | undefined;
}

export function CommitFiles({ repo, sha, focused, onOpen, onAll }: CommitFilesProps): ReactNode {
  const read = useLoaded(`commit ${sha}`, async (link) => answered(await link.request('get-pull-request-commit-files', repo.projectId, repo.folder, withRemote(repo, { sha })), "The commit's files could not be read."));
  return (
    <State of={read}>
      {(answer) => {
        const files = answer.files ?? [];
        return <Files files={files} truncated={answer.truncated} focused={focused} onOpen={(file) => onOpen(file, files)} onAll={onAll ? () => onAll(files) : undefined} />;
      }}
    </State>
  );
}
