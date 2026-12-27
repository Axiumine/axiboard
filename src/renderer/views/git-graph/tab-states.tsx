// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The tab's shell and its states with nothing to do: not a repository, and loading (a leaf module: paint.tsx re-exports it).
import type { ReactNode } from 'react';

/** The tab's shell around the repository tabs and what the tab shows under them. */
export function GitGraphTabShell({ className = 'gg-tab-shell', children }: Readonly<{ className?: string; children?: ReactNode }>) {
  return <div className={className}>{children}</div>;
}

export function GitGraphNotRepo({ path }: Readonly<{ path: string }>) {
  return (
    <div className="gg-empty-state">
      <div className="gg-empty-title">Not a Git repository</div>
      <div>{path}</div>
    </div>
  );
}

export function GitGraphLoading() {
  return (
    <div className="gg-loading">
      <span className="gg-loading-dot"></span>Loading commits…
    </div>
  );
}
