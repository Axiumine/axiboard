// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Git tab's Issues view, as GitHub's Issues tab: one repository at a time, its list, an issue's page, and
// the new issue page.
import { useEffect, useSyncExternalStore } from 'react';
import type { ReactElement } from 'react';
import { WorkspaceRepoTabs } from '../git-workspace/WorkspaceRepoTabs';
import type { IssuesController } from './controller';
import { IssueList } from './IssueList';
import { IssuePage } from './IssuePage';
import { NewIssue } from './NewIssue';
import { Empty, Reading } from './parts';

export function IssuesTab({ ctl }: Readonly<{ ctl: IssuesController }>): ReactElement {
  useSyncExternalStore(ctl.subscribe, ctl.getVersion);
  useEffect(() => {
    void ctl.open();
  }, [ctl]);
  if (!ctl.ready) return <Reading what="repositories" />;
  const repos = ctl.state.repositories || [];
  const repo = ctl.selectedRepo();
  if (!repo) return <Empty title="No folders attached">Attach a repository to this project to see its issues here.</Empty>;
  const picker = <WorkspaceRepoTabs projectId={ctl.project.id} view="issues" repos={repos} selection={{ primary: repo.path, paths: [repo.path] }} onOnly={(picked) => ctl.pickRepo(picked.path)} />;
  if (repo.git === false) {
    return (
      <div className="git-tab-shell pr-shell">
        {picker}
        <Empty title="Not a Git repository">{repo.path}</Empty>
      </div>
    );
  }
  const data = ctl.repoData(repo.path);
  const { page } = data;
  let view: ReactElement;
  if (page.kind === 'issue') view = <IssuePage ctl={ctl} repo={repo} data={data} number={page.number} />;
  else if (page.kind === 'new') view = <NewIssue ctl={ctl} repo={repo} data={data} />;
  else view = <IssueList ctl={ctl} repo={repo} data={data} />;
  return (
    <>
      {picker}
      {view}
    </>
  );
}
