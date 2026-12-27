// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Queue tab's label in the project's tab bar: its name, and how many things of the merge queue wait for the user.
import type { ReactElement } from 'react';
import { WAITING_TITLE, waitingCount } from '../../../../shared/src/merge-queue-text';
import { useMergeQueue } from './use-merge-queue';

export function QueueTabLabel({ projectId }: Readonly<{ projectId: string }>): ReactElement {
  const { state } = useMergeQueue(projectId);
  const waiting = state ? waitingCount(state) : 0;
  return (
    <>
      Queue
      {waiting > 0 ? (
        <span className="ws-badge fx-tab-badge" title={WAITING_TITLE} aria-label={`${waiting} waiting for you`}>
          {waiting}
        </span>
      ) : null}
    </>
  );
}
