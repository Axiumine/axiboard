// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Commits tab, by the day they were made, and the files of one commit.
import type { ReactNode } from 'react';
import type { RepoRef } from '@axiboard/shared/issues-model';
import { commitDays } from '@axiboard/shared/pulls-detail-model';
import type { PullRequestCommit, PullRequestFile } from '@axiboard/shared/remote/dto-review';
import { useLoaded } from '../../ui/hooks';
import { List, State, type ListRow } from '../../ui/kit';
import { withRemote } from '../forges/repo';
import { answered, joined } from '../forges/text';
import { Files } from './pull-files';

const rowOf = (day: string, commit: PullRequestCommit): ListRow => ({
  title: `${commit.short} ${commit.headline}`,
  detail: joined(commit.author, day, commit.checks && `checks ${commit.checks.toLowerCase()}`),
});

export function PullCommits({ repo, number, focused, onOpen }: Readonly<{ repo: RepoRef; number: number; focused: boolean; onOpen: (commit: PullRequestCommit) => void }>): ReactNode {
  const commits = useLoaded(`commits ${number}`, async (link) => answered(await link.request('get-pull-request-commits', repo.projectId, repo.folder, withRemote(repo, { number })), 'The commits could not be read.'));
  return (
    <State of={commits}>
      {(answer) => {
        const rows = commitDays(answer.commits ?? []).flatMap(({ day, commits: list }) => list.map((commit) => ({ day, commit })));
        return <List items={rows} keyOf={(row) => row.commit.oid} row={(row) => rowOf(row.day, row.commit)} focused={focused} onOpen={(row) => onOpen(row.commit)} filterable empty="No commits." />;
      }}
    </State>
  );
}

export function CommitFiles({ repo, sha, focused, onOpen }: Readonly<{ repo: RepoRef; sha: string; focused: boolean; onOpen: (file: PullRequestFile) => void }>): ReactNode {
  const read = useLoaded(`commit ${sha}`, async (link) => answered(await link.request('get-pull-request-commit-files', repo.projectId, repo.folder, withRemote(repo, { sha })), "The commit's files could not be read."));
  return <State of={read}>{(answer) => <Files files={answer.files ?? []} truncated={answer.truncated} focused={focused} onOpen={onOpen} />}</State>;
}
