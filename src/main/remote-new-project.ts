// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What New project reads of a folder before it is part of a project: whether it
// is a Git repository, the repositories inside it, and the names of the env
// files a new worktree of it can copy (never what they say). The window's own
// handlers answer. A paired device browses every folder already (list-folders).

import { allow } from './remote-api';
import { getHandler } from './ipc-registry';
import { isPath } from './remote-checks';

allow('get-folder-git-status', [isPath]);
allow('find-folder-repositories', [isPath]);
// list-env-files is taken for the Worktrees tab, which names a project: here there is none yet.
allow('list-folder-env-files', [isPath], {
  run: (_client: unknown, folderPath: string) => getHandler('list-env-files')?.fn(null, folderPath),
});
