// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A merge request's Start button and its "2 sessions" badge, on a row of the list and on its page: "s" starts a session
// on the one under the cursor, "v" opens those that worked on it, as on an issue.
import { mrKey, mrPrompt } from '@axiboard/shared/forge-prompts';
import type { RepoRef } from '@axiboard/shared/issues-model';
import type { GitlabProject, MergeRequestRow } from '@axiboard/shared/remote/dto-gitlab';
import { useState } from 'react';
import { useKeys, useShell } from '../../ui/hooks';
import type { ListRow } from '../../ui/list';
import { useLinked } from '../forges/linked';
import { useRepoDialogs } from '../forges/repo-name';
import { startOn, type StartItem } from '../forges/start-session';
import { joined } from '../forges/text';

function startOf(project: GitlabProject | undefined, mr: MergeRequestRow, folder: string): StartItem | null {
  if (!project?.host || !project.fullPath) return null;
  const { host, fullPath: path } = project;
  return { kind: 'gitlab-mrs', itemText: mrKey(path, mr.iid), prompt: mrPrompt({ host, path }, mr, folder) };
}

export interface MrSessions {
  readonly select: (mr: MergeRequestRow) => void;
  /** The row with the labels and the sessions of the merge request. */
  readonly row: (row: ListRow, mr: MergeRequestRow) => ListRow;
  /** "2 sessions" of the one under the cursor, '' for none. */
  readonly badge: string;
}

interface Asked {
  readonly repo: RepoRef;
  readonly focused: boolean;
  /** The answer that named the project, once it is read. */
  readonly project: GitlabProject | undefined;
  readonly requests: readonly MergeRequestRow[];
}

export function useMrSessions({ repo, focused, project, requests }: Asked): MrSessions {
  const { link, navigation } = useShell();
  const dialogs = useRepoDialogs()(repo.folder);
  const linked = useLinked(repo.projectId);
  const [iid, setIid] = useState<number>();
  const under = requests.find((mr) => mr.iid === iid) ?? requests[0];
  const start = under ? startOf(project, under, repo.folder) : null;
  const starter = { link, dialogs, navigation, projectId: repo.projectId };
  useKeys(
    focused,
    start
      ? [
          { key: 's', label: 'start', run: () => void startOn(starter, start) },
          { key: 'v', label: 'sessions', run: () => void linked.open(start) },
        ]
      : [],
  );
  const row = (drawn: ListRow, mr: MergeRequestRow): ListRow => ({ ...drawn, labels: mr.labels, detail: joined(drawn.detail, linked.badge(startOf(project, mr, repo.folder))) });
  return { select: (mr) => setIid(mr.iid), row, badge: linked.badge(start) };
}
