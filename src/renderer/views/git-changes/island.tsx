// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Git Changes tab (renderProjectGitTab, the Changes view of a project's Git tab, React) is imported by its
// callers; gitChangesRefreshAfterCommit, openCommitDialog and registerCommitInputAction (Commit Staged Changes, with
// the Write commit message button) are imported by theirs (page-deps.ts). What is left to install is the commit
// message button. (renderProjectGitTab, which the golden tests drive the tab through by name, is
// testing/page-names/views/git-changes/island.ts.)
import { installDiffFind } from '../diff-find/diff-find';
import { installCommitMessageButton } from './commit-message-button';

export function installGitChanges(): void {
  installCommitMessageButton();
  installDiffFind(); // Cmd/Ctrl+F in the diffs shown as text, here and in the pull requests
}
