// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The merged worktrees of the "Remove merged" dialog as checkboxes (legacy
// wtMergedListHtml; worktrees-changes.ts keeps the string twin the goldens
// compare). One that git's history does not show as merged says how that is
// known. One that cannot go is disabled with the reason. One with running
// sessions, or still at the base's tip (just made, nothing done in it yet), can
// go but is not ticked for you.
import type { ReactElement } from 'react';
import { wtRowPath } from './worktrees-list';
import type { LiveSession, WorktreeRepo } from './worktrees-list';
import { wtMergedHow } from './worktrees-changes';
import type { WtMergedResult } from './worktrees-changes';

export function WtMergedList({
  result,
  repo,
  live = new Map(),
  homeDir = '',
  word = 'branch',
}: Readonly<{
  result: WtMergedResult;
  repo: WorktreeRepo;
  live?: ReadonlyMap<string, readonly LiveSession[]>;
  homeDir?: string;
  /** What the version control calls what a worktree is on. */
  word?: string;
}>): ReactElement {
  const note = result.note ? <div className="add-project-hint">{result.note}</div> : null;
  if (!result.worktrees.length) {
    return (
      <>
        <div className="add-project-hint">
          No worktree has a {word} merged into <span className="mono">{result.base}</span>.
        </div>
        {note}
      </>
    );
  }
  return (
    <>
      <div className="wt-merged-list">
        {result.worktrees.map((item, i) => {
          const running = (live.get(item.path) || []).length;
          const notes = [wtRowPath(item, repo, homeDir), wtMergedHow(item, result.base), item.reason, item.fresh ? 'no commits of its own yet' : '', running ? `${running} running` : ''].filter(Boolean);
          const ticked = !!item.eligible && !running && !item.fresh;
          return (
            <label key={i} className={`wt-check${item.eligible ? '' : ' disabled'}`} title={item.path}>
              <input type="checkbox" data-merged={i} defaultChecked={ticked} disabled={!item.eligible} />
              <span>
                <span className="mono">{item.branch}</span>
                <span className="wt-check-help">{notes.join(' · ')}</span>
              </span>
            </label>
          );
        })}
      </div>
      {note}
    </>
  );
}
