// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A repository beside the list: its folder, its branch and its latest commits.
import type { Repository } from '@axiboard/shared/remote/dto-git';
import { relativeTime } from '@axiboard/shared/session-rows';
import type { ReactNode } from 'react';
import { Message } from '../../ui/state';
import { useTheme } from '../../ui/theme';
import { branchText } from './changes-rows';

const LATEST = 10;

/** A commit ends a merge. Nothing here continues or aborts the rest: the computer's engine offers neither. */
const nextStep = (operation: string): string => (operation === 'merge' ? 'resolve the Merge Changes, stage them, then commit.' : 'resolve the Merge Changes and stage them, then continue or abort it in a terminal.');

export function RepoSummary({ repo }: Readonly<{ repo: Repository }>): ReactNode {
  const theme = useTheme();
  const commits = (repo.commits ?? []).slice(0, LATEST);
  return (
    <box flexDirection="column" paddingLeft={1} paddingRight={1} overflow="hidden">
      <text fg={theme.accent} wrapMode="none" truncate>
        {repo.path}
      </text>
      <text fg={theme.muted}>{branchText(repo)}</text>
      {repo.operation ? <Message text={`A ${repo.operation} is in progress: ${nextStep(repo.operation)}`} tone="warning" /> : null}
      {commits.length ? <text fg={theme.info}>Latest commits</text> : null}
      {commits.map((commit) => (
        <box key={commit.hash} flexDirection="column" flexShrink={0}>
          <text fg={theme.text} wrapMode="none" truncate>
            {commit.subject}
          </text>
          <text fg={theme.muted} wrapMode="none" truncate>{`${commit.shortHash} · ${commit.author} · ${relativeTime(commit.date)}`}</text>
        </box>
      ))}
    </box>
  );
}
