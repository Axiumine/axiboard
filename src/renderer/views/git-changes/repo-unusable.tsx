// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the Changes tab shows for a folder it has nothing to list of: one that is not a Git repository, or one the
// desktop could not read (git-overview.ts), with the reason and a way to read again.
import * as React from 'react';
import type { GitRepo } from './changes-model';

interface UnusableProps {
  repo: GitRepo;
  /** The repository header over it; null in the one-repository view. */
  header: React.ReactNode;
  /** True while the repositories are being read. */
  reading: boolean;
  onRetry: () => void;
}

export function UnusableRepository({ repo, header, reading, onRetry }: UnusableProps): React.ReactElement {
  const state = repo.error ? (
    <div className="git-empty-state">
      <div className="git-empty-title">Could not read this repository</div>
      <div>{repo.path}</div>
      <div className="git-alert">{repo.error}</div>
      <button type="button" className="ws-btn" disabled={reading} onClick={onRetry}>
        {reading ? 'Reading…' : 'Try again'}
      </button>
    </div>
  ) : (
    <div className="git-empty-state">
      <div className="git-empty-title">Not a Git repository</div>
      <div>{repo.path}</div>
    </div>
  );
  return header ? (
    <div className="git-tab-shell">
      {header}
      {state}
    </div>
  ) : (
    state
  );
}
