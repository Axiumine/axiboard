// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The hooks of the app's own engine: the same two rules as git-mq's, as plain sh, which git has on every system (Git
// for Windows brings its own). The branch they guard is read from the queue's folder, so they never go stale.

import fs from 'fs';
import path from 'path';
import type { Repository } from '../repositories';
import { FOLDER } from './store';

export const MARKER = '# managed-by: axiboard merge queue';

const TARGET = `target=$(cat "$(git rev-parse --git-common-dir)/${FOLDER}/target" 2>/dev/null) || exit 0`;

export const HOOKS: Record<string, string> = {
  'pre-commit': `#!/bin/sh
${MARKER}
# Stops an agent from committing on the target branch in the main folder.
[ "$AXIBOARD_ALLOW_ROOT_COMMIT" = 1 ] && exit 0
[ -n "$CLAUDECODE$CLAUDE_CODE_ENTRYPOINT$CODEX_CI$CODEX_THREAD_ID$GROK_CLI$CURSOR_AGENT$ANTIGRAVITY_AGENT" ] || exit 0
# In a worktree, .git is a file.
[ -d .git ] || exit 0
${TARGET}
[ "$(git symbolic-ref --quiet --short HEAD)" = "$target" ] || exit 0
echo "merge queue: agents do not commit on $target in the main folder. Work and commit in a worktree of your own." >&2
exit 1
`,
  'pre-push': `#!/bin/sh
${MARKER}
# Stops a direct push to the target branch: it lands through the merge queue.
[ "$1" = origin ] || exit 0
[ "$(git config --get axiboard.queuepush)" = 1 ] && exit 0
${TARGET}
while read -r _ _ ref _; do
  if [ "$ref" = "refs/heads/$target" ]; then
    echo "merge queue: a direct push to $target is blocked. Commit in a worktree and send the commit to the queue." >&2
    exit 1
  fi
done
exit 0
`,
};

/** The branch the hooks guard from now on. */
export function guardBranch({ commonDir }: Repository, target: string): void {
  fs.mkdirSync(path.join(commonDir, FOLDER), { recursive: true });
  fs.writeFileSync(path.join(commonDir, FOLDER, 'target'), `${target}\n`);
}
