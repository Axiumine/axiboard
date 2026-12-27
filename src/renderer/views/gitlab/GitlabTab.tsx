// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// GitLab in the Git tab: one repository at a time, with the view picked in the tab's bar (merge requests, issues,
// pipelines) once glab, the project and the sign-in are in place; before that, the empty state that says what is missing.
import { useEffect, useSyncExternalStore } from 'react';
import type { ReactElement } from 'react';
import type { GitViewId } from '../../../../shared/src/git-views';
import { WorkspaceRepoTabs } from '../git-workspace/WorkspaceRepoTabs';
import type { GitlabController } from './controller';
import type { GitlabStatus, GitlabTarget, GitlabView } from './model';
import type { GitlabRepository } from './page-deps';
import { Empty, Reading } from './parts';
import { SUBVIEWS } from './subviews';

const GIT_VIEW_OF: Record<GitlabView, GitViewId> = { mrs: 'gitlab-mrs', issues: 'gitlab-issues', pipelines: 'gitlab-pipelines' };

/** Why nothing of GitLab shows yet: what is missing, and what to do about it. */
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
      <button type="button" className="ws-btn ws-btn--sm" data-act="refresh" onClick={onRefresh}>
        Read again
      </button>
    </Empty>
  );
}

/** Whose project is shown, when the repository has several remotes on GitLab. */
function RemoteChoice({ ctl, repo, target }: Readonly<{ ctl: GitlabController; repo: GitlabRepository; target: GitlabTarget }>): ReactElement | null {
  if (target.remotes.length <= 1) return null;
  return (
    <div className="gitlab-remote">
      <select className="ws-select pr-remote" aria-label="Remote" title="Whose project is shown" value={target.remote} onChange={(e) => ctl.pickRemote(repo.path, e.target.value)}>
        {target.remotes.map((remote) => (
          <option key={remote.name} value={remote.name}>{`${remote.name} (${remote.slug})`}</option>
        ))}
      </select>
    </div>
  );
}

function Shown({ ctl, repo }: Readonly<{ ctl: GitlabController; repo: GitlabRepository }>): ReactElement {
  const { status } = ctl.repoStatus(repo.path);
  if (!status) return <Reading what="the project on GitLab" />;
  if (status.state !== 'ready')
    return (
      <Missing
        status={status}
        onRefresh={() => {
          void ctl.load(repo.path);
        }}
      />
    );
  const View = SUBVIEWS[ctl.state.view];
  return (
    <>
      <RemoteChoice ctl={ctl} repo={repo} target={status.target} />
      <div id="gitlab-view">
        <View ctl={ctl} repo={repo} target={status.target} />
      </div>
    </>
  );
}

export function GitlabTab({ ctl }: Readonly<{ ctl: GitlabController }>): ReactElement {
  useSyncExternalStore(ctl.subscribe, ctl.getVersion);
  useEffect(() => {
    void ctl.open();
  }, [ctl]);
  if (!ctl.ready) return <Reading what="repositories" />;
  const repos = ctl.state.repositories || [];
  const repo = ctl.selectedRepo();
  if (!repo) return <Empty title="No folders attached">Attach a repository to this project to see it on GitLab here.</Empty>;
  const picker = <WorkspaceRepoTabs projectId={ctl.project.id} view={GIT_VIEW_OF[ctl.state.view]} repos={repos} selection={{ primary: repo.path, paths: [repo.path] }} onOnly={(picked) => ctl.pickRepo(picked.path)} />;
  if (repo.git === false)
    return (
      <div className="git-tab-shell pr-shell">
        {picker}
        <Empty title="Not a Git repository">{repo.path}</Empty>
      </div>
    );
  return (
    <>
      {picker}
      <Shown ctl={ctl} repo={repo} />
    </>
  );
}
