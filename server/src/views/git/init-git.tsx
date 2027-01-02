// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Offered while the project's folder is not a Git repository of its own, as on the desktop: git init, with no commit. It
// is not shown over a commit of another repository, where it would read as that commit's.
import type { GitInfo } from '@axiboard/shared/remote/dto-git';
import type { ReactNode } from 'react';
import { useKeys, useShell, type Loaded } from '../../ui/hooks';
import { Message } from '../../ui/state';
import { attempt, refused } from './failure';

export interface InitGitProps {
  readonly projectId: string;
  readonly info: Loaded<GitInfo>;
  readonly focused: boolean;
}

export function InitGit({ projectId, info, focused }: InitGitProps): ReactNode {
  const { link, dialogs } = useShell();
  const offered = info.data?.projectFolder?.git === false && link.has('init-project-folder-git');
  const init = (): void =>
    void attempt(dialogs, 'git init', async () => {
      refused(await link.request('init-project-folder-git', projectId));
      info.reload();
    });
  // Not in the status line: the message says the key, and the list's own keys need the room.
  useKeys(focused && offered, [{ key: 'shift+i', run: init }]);
  return offered ? <Message text="The project folder is not a Git repository: shift+i runs git init in it." /> : null;
}
