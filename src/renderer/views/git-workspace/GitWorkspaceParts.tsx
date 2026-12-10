// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Git tab's React parts (workspace.ts): the shell (the views' bar and the
// element each view draws into) and the confirm dialog of discarding and
// ignoring. Same markup as the HTML the legacy file wrote.
import { createRef } from 'react';
import type { RefObject } from 'react';
import { mountIsland, unmountIsland } from '../../app/mount';
import { OverlayPortal } from '../../ui/overlay-target';

export interface GitWorkspaceShellProps {
  view: string;
  views: string[];
  labels: Record<string, string>;
  onPick(view: string): void;
}

export function GitWorkspaceShell({ view, views, labels, onPick }: GitWorkspaceShellProps) {
  return (
    <>
      <div className="git-workspace-subnav">
        <div className="git-workspace-nav" role="tablist" aria-label="Git view">
          {views.map(name => (
            <button
              key={name} type="button" id={`git-workspace-${name}-tab`} className={`git-workspace-nav-btn${view === name ? ' active' : ''}`}
              data-git-view={name} role="tab" aria-selected={view === name} aria-controls="git-workspace-view" onClick={() => onPick(name)}
            >{labels[name]}</button>
          ))}
        </div>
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
  onAnswer(value: boolean): void;
}

export function GitChangesConfirmDialog({ title, detail, confirm, cancelRef, onAnswer }: ConfirmProps) {
  return (
    <div className="add-project-overlay gg-dialog-overlay gg-confirm-overlay" data-react-owned="">
      <div className="add-project-dialog gg-dialog gg-confirm-dialog" role="alertdialog" aria-modal="true">
        <h3>{title}</h3>
        <div className="add-project-hint">{detail}</div>
        <div className="add-project-actions">
          <button ref={cancelRef} type="button" className="add-project-cancel-btn" onClick={() => onAnswer(false)}>Cancel</button>
          <button type="button" className="add-project-add-btn gg-dialog-primary gg-dialog-primary-danger" onClick={() => onAnswer(true)}>{confirm}</button>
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
  mountIsland(root, <OverlayPortal kind="dialog"><GitChangesConfirmDialog {...props} cancelRef={cancelRef} /></OverlayPortal>, { sync: true });
  cancelRef.current?.focus();
  return { close: () => { unmountIsland(root, { sync: true }); } };
}
