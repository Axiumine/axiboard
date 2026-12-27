// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// New pull request…, as the Pull Requests tab runs it: the dialog (new-pr-dialog.tsx) for the first
// repository shown, GitHub asked through the tab's own calls, and the tab told when it is made. What
// it needs of the tab (tab.tsx) is given in `tab`, so this file imports nothing of it at run time.
import { openNewPullRequest } from './new-pr-dialog';
import type * as Tab from './tab';

/** The functions of the tab this flow calls. */
type TabFns = Pick<typeof Tab, 'prShownRepos' | 'prRepoState' | 'prApi' | 'prRemoteOpts' | 'prSetNotice' | 'prLoad'>;

/** GitHub makes it from two branches of the first repository shown, and the list is read again. */
export function prOpenNewPullRequest(project: Tab.Project, state: Tab.PrTabState, tab: TabFns): void {
  const repo = tab.prShownRepos(state).at(0);
  if (!repo || state.dialogOpen) return;
  const data = tab.prRepoState(project.id, state, repo.path);
  state.dialogOpen = true;
  openNewPullRequest({
    repo: data.open?.repo.nameWithOwner || repo.path,
    api: {
      branches: (query) => tab.prApi('getPullRequestBranches', project.id, repo.path, tab.prRemoteOpts(data, { query })),
      create: (fields) => tab.prApi('editPullRequest', project.id, repo.path, tab.prRemoteOpts(data, { kind: 'create', ...fields })),
    },
    onClosed: () => {
      state.dialogOpen = false;
    },
    onCreated: (answer) => {
      tab.prSetNotice(project, state, { kind: 'ok', text: answer.message || 'Pull request created.' });
      void tab.prLoad(project, state, repo.path, { quiet: true });
    },
  });
}
