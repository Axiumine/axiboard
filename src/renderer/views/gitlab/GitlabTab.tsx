// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The GitLab tab: one repository at a time, with its bar of views (merge requests, issues, pipelines) once
// glab, the project and the sign-in are in place; before that, the empty state that says what is missing.
import { useEffect, useSyncExternalStore } from 'react';
import type { ReactElement } from 'react';
import { RepoTabs } from '../../ui/RepoTabs';
import type { GitlabController } from './controller';
import { GITLAB_LABELS, GITLAB_VIEWS } from './model';
import type { GitlabStatus, GitlabTarget } from './model';
import type { GitlabRepository } from './page-deps';
import { Empty, Reading } from './parts';
import { SUBVIEWS } from './subviews';

/** Why the tab shows nothing of GitLab yet: what is missing, and what to do about it. */
export function Missing({ status, onRefresh }: Readonly<{ status: Exclude<GitlabStatus, { state: 'ready' }>; onRefresh: () => void }>): ReactElement {
  let title: string;
  let hint: string | null = null;
  if (status.state === 'glab-missing') title = 'The GitLab CLI is missing';
  else if (status.state === 'signed-out') title = `Sign in to ${status.target.host}`;
  else if (status.state === 'no-project') {
    title = 'No GitLab remote';
    if (status.otherHosts.length) hint = `If ${status.otherHosts.join(' or ')} is a GitLab server, sign in to it with glab (glab auth login --hostname <host>) and read again.`;
  } else title = 'GitLab could not be read';
  return (
    <Empty title={title}>
      <div>{status.error}</div>
      {hint ? <div>{hint}</div> : null}
      <button type="button" className="ws-btn ws-btn--sm" data-act="refresh" onClick={onRefresh}>Read again</button>
    </Empty>
  );
}

function Bar({ ctl, target }: Readonly<{ ctl: GitlabController; target: GitlabTarget }>): ReactElement {
  const repo = ctl.selectedRepo();
  return (
    <div className="git-workspace-subnav">
      <div className="git-workspace-nav" role="tablist" aria-label="GitLab view">
        {GITLAB_VIEWS.map(view => (
          <button
            key={view} type="button" id={`gitlab-${view}-tab`} className={`git-workspace-nav-btn${ctl.state.view === view ? ' active' : ''}`}
            role="tab" aria-selected={ctl.state.view === view} aria-controls="gitlab-view" onClick={() => ctl.pickView(view)}
          >{GITLAB_LABELS[view]}</button>
        ))}
      </div>
      {target.remotes.length > 1 && repo ? (
        <select className="session-filter-select" aria-label="Remote" value={target.remote} onChange={e => ctl.pickRemote(repo.path, e.target.value)}>
          {target.remotes.map(remote => <option key={remote.name} value={remote.name}>{`${remote.name} (${remote.slug})`}</option>)}
        </select>
      ) : null}
    </div>
  );
}

function Shown({ ctl, repo }: Readonly<{ ctl: GitlabController; repo: GitlabRepository }>): ReactElement {
  const data = ctl.repoStatus(repo.path);
  const { status } = data;
  if (!status) return <Reading what="the project on GitLab" />;
  if (status.state !== 'ready') return <Missing status={status} onRefresh={() => { void ctl.load(repo.path); }} />;
  const View = SUBVIEWS[ctl.state.view];
  return (
    <>
      <Bar ctl={ctl} target={status.target} />
      <div className="git-workspace-view" id="gitlab-view" role="tabpanel" aria-labelledby={`gitlab-${ctl.state.view}-tab`}>
        <View ctl={ctl} repo={repo} target={status.target} />
      </div>
    </>
  );
}

export function GitlabTab({ ctl }: Readonly<{ ctl: GitlabController }>): ReactElement {
  useSyncExternalStore(ctl.subscribe, ctl.getVersion);
  useEffect(() => { void ctl.open(); }, [ctl]);
  if (!ctl.ready) return <Reading what="repositories" />;
  const repos = ctl.state.repositories || [];
  const repo = ctl.selectedRepo();
  if (!repo) return <Empty title="No folders attached">Attach a repository to this project to see it on GitLab here.</Empty>;
  const picker = <RepoTabs repos={repos} selection={{ primary: repo.path, paths: [repo.path] }} onOnly={picked => ctl.pickRepo(picked.path)} />;
  if (repo.git === false) return <div className="git-tab-shell pr-shell">{picker}<Empty title="Not a Git repository">{repo.path}</Empty></div>;
  return <>{picker}<Shown ctl={ctl} repo={repo} /></>;
}
