// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The small pieces GitLab's views draw everywhere: the empty and the reading states.
import type { ReactElement, ReactNode } from 'react';

export const Empty = ({ title, children }: Readonly<{ title: string; children?: ReactNode }>): ReactElement => (
  <div className="git-empty-state">
    <div className="git-empty-title">{title}</div>
    <div>{children}</div>
  </div>
);

export const Reading = ({ what }: Readonly<{ what: string }>): ReactElement => (
  <div className="git-loading">
    <span className="git-loading-dot"></span>
    {`Reading ${what}…`}
  </div>
);
