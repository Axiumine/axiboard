// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What a list says before its first answer, when it could not be read and when it has nothing.
import type { ReactElement, ReactNode } from 'react';
import type { AgentData } from './agent-knowledge-data';

export function ReadState({ read, children }: Readonly<{ read: Pick<AgentData<unknown>, 'isRead' | 'error' | 'reload'>; children: ReactNode }>): ReactElement {
  if (!read.isRead) return <div className="plans-empty">Loading…</div>;
  if (!read.error) return <>{children}</>;
  return (
    <div className="plans-empty" role="alert">
      {read.error}
      <button type="button" className="ws-btn ws-btn--sm agp-retry" onClick={read.reload}>
        Retry
      </button>
    </div>
  );
}
