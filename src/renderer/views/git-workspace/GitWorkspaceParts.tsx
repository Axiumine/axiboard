// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Git tab's React parts (workspace.ts): the shell (the repositories, the
// bar of the views the shown one has, and the element each view draws into)
// and the confirm dialog of discarding and ignoring.
import { createRef, useSyncExternalStore } from 'react';
import type { RefObject } from 'react';
import { GIT_VIEW_LABELS, gitViewFor, noForgeText } from '../../../../shared/src/git-views';
import type { GitViewId } from '../../../../shared/src/git-views';
import { mountIsland, unmountIsland } from '../../app/mount';
import { RepoTabs } from '../../ui/RepoTabs';
import type { RepoTabRepo } from '../../ui/RepoTabs';
import { ScrollingTabs } from '../../ui/ScrollingTabs';
import { OverlayPortal } from '../../ui/overlay-target';
import { forgesOfRepo, gitBarModel, gitBarVersion, readForges, rowOfView, subscribeGitBar } from './bar-state';
import type { GitBarModel } from './bar-state';

export interface GitWorkspaceShellProps {
  projectId: string;
  view: GitViewId;
  /** Another view of the repository shown. */
  onPick(view: GitViewId): void;
  /** A repository by its name, when the row is not the view's own or the view is not one it has. */
  onMove(view: GitViewId, repoPath: string): void;
}

/** Why a repository has no view of GitHub or GitLab, and how a server gets its own. */
function NoForge({ hosts, reading, onRead }: Readonly<{ hosts: string[]; reading: boolean; onRead: () => void }>) {
  const { text, command } = noForgeText(hosts);
  return (
    <div className="git-workspace-note">
      <span>
        {text}
        {command ? (
          <>
            {' '}
            <code>{command}</code>
          </>
        ) : null}
      </span>
      <button type="button" className="ws-btn ws-btn--sm" data-act="read-forges" disabled={reading} onClick={onRead}>
        {reading ? 'Reading…' : 'Read again'}
      </button>
    </div>
  );
}

/** The repositories, on top of the views. A name on a service the open view does not read opens the view in its place there. */
function Repositories({ projectId, view, row, onMove }: Readonly<Pick<GitWorkspaceShellProps, 'projectId' | 'view' | 'onMove'> & { row: GitBarModel['row'] }>) {
  const repos = row?.repos ?? [];
  if (!row || repos.length <= 1) return null;
  const onOnly = (repo: RepoTabRepo) => {
    const next = gitViewFor(view, forgesOfRepo(projectId, repo.path));
    const own = rowOfView(projectId, view);
    if (next === view && own) own.onOnly?.(repo);
    else onMove(next, repo.path);
  };
  const onToggle = (repo: RepoTabRepo) => rowOfView(projectId, view)?.onToggle?.(repo) ?? false;
  // One list of pull requests takes only repositories that have some.
  const checkable = (repo: RepoTabRepo) => view !== 'pulls' || forgesOfRepo(projectId, repo.path)?.github !== false;
  return (
    <div className="git-workspace-repos">
      <RepoTabs {...row} checkable={checkable} onOnly={onOnly} onToggle={onToggle} />
    </div>
  );
}

export function GitWorkspaceShell({ projectId, view, onPick, onMove }: Readonly<GitWorkspaceShellProps>) {
  useSyncExternalStore(subscribeGitBar, gitBarVersion);
  const model = gitBarModel(projectId, view);
  return (
    <>
      <Repositories projectId={projectId} view={view} row={model.row} onMove={onMove} />
      <div className="git-workspace-subnav">
        <ScrollingTabs
          className="git-workspace-nav"
          role="tablist"
          activeSelector=".git-workspace-nav-btn.active"
          barRef={(el) => {
            el?.setAttribute('aria-label', 'Git view');
          }}
          revealKey={view}
        >
          {model.views.map((name) => (
            <button key={name} type="button" id={`git-workspace-${name}-tab`} className={`git-workspace-nav-btn${view === name ? ' active' : ''}`} data-git-view={name} role="tab" aria-selected={view === name} aria-controls="git-workspace-view" onClick={() => onPick(name)}>
              {GIT_VIEW_LABELS[name]}
            </button>
          ))}
        </ScrollingTabs>
        {/* The History's commands, drawn by the History itself (git-graph/head-commands.tsx); a new element for each view. */}
        <div key={view} className="git-workspace-commands" />
        {model.unknownHosts ? (
          <NoForge
            hosts={model.unknownHosts}
            reading={model.reading}
            onRead={() => {
              void readForges(projectId, { fresh: true });
            }}
          />
        ) : null}
      </div>
      {/* A new element for each view, as each draw of the legacy tab gave. */}
      <div key={view} className="git-workspace-view" id="git-workspace-view" role="tabpanel" aria-labelledby={`git-workspace-${view}-tab`} />
    </>
  );
}

/** Draw the shell into the tab's body now; the caller draws the view into #git-workspace-view right after. */
export function mountGitWorkspaceShell(body: Element, props: GitWorkspaceShellProps): void {
  mountIsland(body, <GitWorkspaceShell {...props} />, { sync: true });
}

export interface ConfirmProps {
  title: string;
  detail: string;
  confirm: string;
  cancelRef: RefObject<HTMLButtonElement | null>;
  onAnswer: (value: boolean) => void;
}

export function GitChangesConfirmDialog({ title, detail, confirm, cancelRef, onAnswer }: Readonly<ConfirmProps>) {
  return (
    <div className="add-project-overlay gg-dialog-overlay gg-confirm-overlay" data-react-owned="">
      <div className="add-project-dialog gg-dialog gg-confirm-dialog" role="alertdialog" aria-modal="true">
        <h3>{title}</h3>
        <div className="add-project-hint">{detail}</div>
        <div className="add-project-actions">
          <button ref={cancelRef} type="button" className="add-project-cancel-btn" onClick={() => onAnswer(false)}>
            Cancel
          </button>
          <button type="button" className="add-project-add-btn gg-dialog-primary gg-dialog-primary-danger" onClick={() => onAnswer(true)}>
            {confirm}
          </button>
        </div>
      </div>
    </div>
  );
}

/**
 * Show the dialog at the end of the body (portalled from a root of its own,
 * never in the page), its Cancel focused; `close` takes it away.
 */
export function openGitChangesConfirmDialog(props: Omit<ConfirmProps, 'cancelRef'>): { close(): void } {
  const root = document.createElement('div');
  const cancelRef = createRef<HTMLButtonElement>();
  mountIsland(
    root,
    <OverlayPortal kind="dialog">
      <GitChangesConfirmDialog {...props} cancelRef={cancelRef} />
    </OverlayPortal>,
    { sync: true },
  );
  cancelRef.current?.focus();
  return {
    close: () => {
      unmountIsland(root, { sync: true });
    },
  };
}
