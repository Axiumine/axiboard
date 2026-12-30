// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The repository question of Attach folder (legacy projects-view.js, askRepoMode) in React: a small
// dialog that resolves 'in-place', 'worktree' or null (Cancel, Escape). The same overlay and markup;
// a click on the backdrop does nothing, as in the legacy dialog.
import type { ReactElement } from 'react';
import { mountIsland, unmountIsland } from '../../app/mount';
import { E } from './list-env';
import { appendToPageBody } from '../../ui/overlay-target';
import { useGlobalEvent } from '../sidebar/owner-document';

type RepoMode = 'in-place' | 'worktree';

function RepoModeDialog({ folderPaths, branch, onFinish }: Readonly<{ folderPaths: string[]; branch?: string | undefined; onFinish: (value: RepoMode | null) => void }>): ReactElement {
  // Escape closes it, as legacy: a listener on the document (heard in the sidebar's window too).
  useGlobalEvent('document', 'keydown', (e) => {
    if ('key' in e && e.key === 'Escape') onFinish(null);
  });
  const on = branch ? `, on ${branch}` : '';
  const question = folderPaths.length > 1 ? `These are ${folderPaths.length} git repositories. How should the project work in them?` : `This is a git repository${on}. How should the project work in it?`;
  return (
    <div className="add-project-overlay">
      <div className="add-project-dialog ws-prompt np-ask-dialog">
        <h3>{folderPaths.map((path) => E.pathBasename(path)).join(', ')}</h3>
        <div className="add-project-hint">{question}</div>
        <div className="np-ask-opts">
          <div className="np-ask-opt">
            <button type="button" className="ws-btn np-ask-btn" data-mode="in-place" onClick={() => onFinish('in-place')}>
              As it is
            </button>
            <div className="np-help">Sessions work in the folder, on whatever is checked out.</div>
          </div>
          <div className="np-ask-opt">
            <button type="button" className="ws-btn np-ask-btn np-ask-btn--wt" data-mode="worktree" onClick={() => onFinish('worktree')}>
              New worktree
            </button>
            <div className="np-help">A worktree under the project on its branch. Your checkout is untouched.</div>
          </div>
        </div>
        <div className="add-project-actions">
          <button className="add-project-cancel-btn" type="button" onClick={() => onFinish(null)}>
            Cancel
          </button>
        </div>
      </div>
    </div>
  );
}

/** The repository question as a small dialog, one for all the repositories given. Resolves 'in-place', 'worktree' or null. */
export function askRepoMode(folderPath: string | string[], info: { branch?: string } | null | undefined): Promise<RepoMode | null> {
  return new Promise((resolve) => {
    // A classless container in the main window's body (it never brought the main window forward).
    const container = appendToPageBody(document.createElement('div'));
    let done = false;
    const finish = (value: RepoMode | null): void => {
      if (done) return;
      done = true;
      unmountIsland(container, { sync: true });
      container.remove();
      resolve(value);
    };
    mountIsland(container, <RepoModeDialog folderPaths={Array.isArray(folderPath) ? folderPath : [folderPath]} branch={info?.branch} onFinish={finish} />, { sync: true });
  });
}
