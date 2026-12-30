// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The conflicts of an open pull request (conflicts.tsx), with the session that may resolve them.
import type { ReactElement } from 'react';
import { conflictItem, conflictPrompt } from './conflict-model';
import { PullConflicts } from './conflicts';
import { str } from './conversation-base';
import type { DetailCtx } from './detail-model';
import { pageDeps } from './page-deps';

export function GithubConflicts({ ctx }: Readonly<{ ctx: DetailCtx }>): ReactElement {
  const { project, repoPath, pr, data, d } = ctx;
  const request = { forge: 'github' as const, number: pr.number, project: str(data.open?.repo.nameWithOwner), branch: str(pr.head), base: str(pr.base), repoPath };
  const start = (files: string[], anchor: Element): void => {
    pageDeps.startMenu(project, { kind: 'github-pulls', itemText: conflictItem(request), prompt: conflictPrompt(request, files) }, anchor);
  };
  return <PullConflicts projectId={project.id} folder={repoPath} head={d.conversation?.pr?.headOid} branch={request.branch} start={start} ask={{ forge: 'github', remote: data.remote, number: pr.number, base: request.base }} />;
}
