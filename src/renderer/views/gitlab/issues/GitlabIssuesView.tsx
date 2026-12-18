// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The GitLab tab's Issues view, as GitHub's Issues tab: one repository at a time, its list, an issue's page, and the
// new issue page, through glab.
import { useEffect, useSyncExternalStore } from 'react';
import type { ReactElement } from 'react';
import type { SubviewProps } from '../subview-props';
import { issuesController } from './controller';
import { IssueList } from './IssueList';
import { IssuePage } from './IssuePage';
import { NewIssue } from './NewIssue';

export function GitlabIssuesView({ ctl: tab, repo, target }: Readonly<SubviewProps>): ReactElement {
  const issues = issuesController(tab.project, repo.path);
  const { remote, host, path } = target;
  useSyncExternalStore(issues.subscribe, issues.getVersion);
  useEffect(() => { void issues.open({ remote, host, path }); }, [issues, remote, host, path]);
  const { view } = issues.data;
  const here = { remote, host, path };
  if (view.kind === 'issue') return <IssuePage ctl={issues} repo={repo} target={here} number={view.number} />;
  if (view.kind === 'new') return <NewIssue ctl={issues} target={here} />;
  return <IssueList ctl={issues} repo={repo} target={here} />;
}
