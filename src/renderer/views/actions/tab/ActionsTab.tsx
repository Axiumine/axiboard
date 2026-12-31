// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The project Actions tab in React: what project-actions-view.js draws into
// the Git tab's body (renderProjectActionsTab): the repository picker, the
// header, the notice, the sidebar of workflows and Management, and the page
// beside it (the runs list with its filters and pages, a workflow's head, a
// workflow file), with the states of gh missing, not signed in, no workflows
// and errors. Same DOM, classes, text, timers and window.api calls as the
// legacy view: its goldens (testing/golden/r8/__goldens__/tab-*.json) pin it.
// The run, job and Management pages are other components: `renderPage` draws
// them into the page area, `hooks.load` reads them.
import * as React from 'react';
import { pageDeps } from '../page-deps';
import { ACT_ICONS, PICONS } from './icons';
import { WorkspaceRepoTabs } from '../../git-workspace/WorkspaceRepoTabs';
import { useGlobalEvent } from '../../sidebar/owner-document';
import { ActionsTabController, actRepoData } from './controller';
import type { PageHooks } from './controller';
import type { Notice, Project, RepoData, Repository } from './types';
import { present } from '../../../../common/present';
import { maybe } from '../../../../common/maybe';
import { StateIcon } from './state-icon';
import { RunSidebar, Sidebar } from './sidebar';
import { ErrorBlock, Loading } from './states';
import { RunsPage } from './runs-page';
import { FilePage } from './file-page';
import { handleClick } from './click';

export { StateIcon, Sidebar, ErrorBlock, Loading, handleClick };
export { countText, runMetaText, RunRow, RunsList } from './runs-list';
export { WorkflowHead } from './runs-page';
export { YamlViewer } from './file-page';

// --- The tab ---

export interface ActionsTabProps {
  project: Project;
  /** How the other pages (a run, a job, Management) are read. */
  hooks?: PageHooks;
  /** Draws the run, job and Management pages into the page area. */
  renderPage?: (controller: ActionsTabController, data: RepoData) => React.ReactNode;
  /** Gives the controller to the caller (the island, tests). */
  controllerRef?: React.RefObject<ActionsTabController | null>;
  /** Whether the tab is the one on screen (actActiveBody): the polling reads only then. */
  isActive?: () => boolean;
}

export function ActionsTab({ project, hooks, renderPage, controllerRef, isActive }: Readonly<ActionsTabProps>): React.ReactElement {
  const [controller] = React.useState(() => new ActionsTabController(project));
  if (hooks) controller.hooks = hooks;
  if (isActive) controller.isActive = isActive;
  if (controllerRef) controllerRef.current = controller;
  React.useSyncExternalStore(controller.subscribe, controller.getVersion);
  React.useEffect(() => {
    controller.start();
    return () => {
      controller.release();
    };
  }, [controller]);
  // The window (or the sidebar's, while detached) coming back to the front refreshes the runs.
  useGlobalEvent('window', 'focus', () => {
    controller.onWindowFocus();
  });

  const dialog = controller.dialog;
  return (
    <>
      <TabContent controller={controller} renderPage={renderPage} />
      {dialog ? <React.Fragment key={dialog.key}>{dialog.node}</React.Fragment> : null}
    </>
  );
}

function TabContent({ controller, renderPage }: Readonly<{ controller: ActionsTabController; renderPage: ActionsTabProps['renderPage'] }>): React.ReactElement {
  const state = controller.state;
  if (!controller.ready)
    return (
      <div className="git-loading">
        <span className="git-loading-dot"></span>Reading repositories…
      </div>
    );
  const repos = state.repositories || [];
  if (!repos.length) {
    return (
      <div className="git-empty-state">
        <div className="git-empty-title">No folders attached</div>
        <div>Attach a repository to this project to see its GitHub Actions here.</div>
      </div>
    );
  }
  const repo = present(controller.selectedRepo(), 'repository');
  const onOnly = (picked: Repository) => {
    if (state.selectedRepo === picked.path) return;
    state.selectedRepo = picked.path;
    state.notice = null;
    controller.paint();
    controller.ensureLoaded();
  };
  const picker = <WorkspaceRepoTabs projectId={controller.project.id} view="actions" repos={repos} selection={{ primary: repo.path, paths: [repo.path] }} onOnly={onOnly} />;
  if (repo.git === false) {
    return (
      <div className="git-tab-shell act-shell">
        {picker}
        <div className="git-empty-state">
          <div className="git-empty-title">Not a Git repository</div>
          <div>{repo.path}</div>
        </div>
      </div>
    );
  }
  return <Shell controller={controller} repo={repo} picker={picker} renderPage={renderPage} />;
}

function NoticeLine({ notice, onDismiss }: Readonly<{ notice: Notice; onDismiss: () => void }>): React.ReactElement {
  return (
    <div className={`wt-notice wt-notice--${notice.kind}`} role="status">
      {notice.kind === 'busy' ? <span className="git-loading-dot"></span> : null}
      <span className="wt-notice-text">{notice.text}</span>
      {notice.kind === 'busy' ? null : (
        <button type="button" className="wt-notice-close" title="Dismiss" aria-label="Dismiss" onClick={onDismiss}>
          {PICONS.x(10)}
        </button>
      )}
    </div>
  );
}

function RemoteSelect({ controller, repoPath, data }: Readonly<{ controller: ActionsTabController; repoPath: string; data: RepoData }>): React.ReactElement | null {
  const remotes = maybe(data.remotes) || [];
  const remoteCurrent = data.remote || remotes[0]?.name;
  if (remotes.length < 2) return null;
  const changeRemote = (value: string) => {
    const fresh = actRepoDataLike(value, data);
    controller.state.repos.set(repoPath, fresh);
    pageDeps.prSaveRemote(controller.project.id, repoPath, value);
    controller.repaint();
    void controller.loadWorkflows(repoPath);
    controller.loadPage();
  };
  return (
    <select key={remoteCurrent} className="ws-select pr-remote" id="act-remote" title="Whose workflows are shown" aria-label="Remote" defaultValue={remoteCurrent} onChange={(e) => changeRemote(e.currentTarget.value)}>
      {remotes.map((r) => (
        <option key={r.name} value={r.name}>{`${r.name} · ${r.slug}`}</option>
      ))}
    </select>
  );
}

function TopBar({ controller, repo, data }: Readonly<{ controller: ActionsTabController; repo: Repository; data: RepoData }>): React.ReactElement {
  const state = controller.state;
  return (
    <div className="git-tab-top">
      <div className="pr-heading">
        <div className="git-tab-title">Actions</div>
        <div className="git-tab-path" id="act-summary" title={repo.path}>
          {controller.summary}
        </div>
      </div>
      <div className="pr-top-actions">
        <span id="act-remote-slot">
          <RemoteSelect controller={controller} repoPath={repo.path} data={data} />
        </span>
        <button
          type="button"
          className="ws-btn ws-btn--sm act-side-toggle"
          id="act-side-toggle"
          aria-expanded={controller.sideDom}
          title="Workflows and Management"
          onClick={() => {
            state.sideOpen = !state.sideOpen;
            controller.sideDom = state.sideOpen;
            controller.bump();
          }}
        >
          {ACT_ICONS.menu(13)}
          <span>Menu</span>
        </button>
        <button type="button" className="ws-btn ws-btn--sm ws-btn--icon" id="act-refresh" title="Refresh" onClick={() => controller.refresh({ notice: true })}>
          {PICONS.refresh(13)}
        </button>
      </div>
    </div>
  );
}

/** The page beside the sidebar: the runs, a workflow file, or what another component draws. */
function mainContent(controller: ActionsTabController, data: RepoData, renderPage: ActionsTabProps['renderPage']): React.ReactElement {
  const page = data.page;
  if (controller.mainError) return <ErrorBlock entry={controller.mainError} />;
  if (page.kind === 'runs') return <RunsPage controller={controller} data={data} page={page} />;
  if (page.kind === 'file') return <FilePage data={data} page={page} />;
  return <>{renderPage ? renderPage(controller, data) : null}</>;
}

function Shell({ controller, repo, picker, renderPage }: Readonly<{ controller: ActionsTabController; repo: Repository; picker: React.ReactNode; renderPage: ActionsTabProps['renderPage'] }>): React.ReactElement {
  const data = controller.repoData(repo.path);
  const page = data.page;
  const notice = controller.state.notice;
  const onClick = (e: React.MouseEvent) => handleClick(controller, e);
  const main = mainContent(controller, data, renderPage);
  // The run, job and Management pages handle their own clicks (the legacy actOnRunClick, actOnManageClick, "←" and "Try again" too).
  const ownClicks = !controller.mainError && page.kind !== 'runs' && page.kind !== 'file';
  return (
    <div className="git-tab-shell act-shell">
      {picker}
      <TopBar controller={controller} repo={repo} data={data} />
      <div id="act-notice">{notice ? <NoticeLine notice={notice} onDismiss={() => controller.setNotice(null)} /> : null}</div>
      <div className={`act-layout${controller.sideDom ? ' is-side-open' : ''}`} id="act-layout">
        <nav className="act-side" id="act-side" aria-label="Actions" onClick={onClick}>
          {page.kind === 'run' || page.kind === 'job' ? <RunSidebar data={data} page={page} /> : <Sidebar data={data} />}
        </nav>
        <section className="act-main" id="act-main" onClick={ownClicks ? undefined : onClick}>
          {main}
        </section>
      </div>
    </div>
  );
}

function actRepoDataLike(remote: string, old: RepoData): RepoData {
  const fresh = actRepoData(remote);
  fresh.remotes = old.remotes;
  return fresh;
}
