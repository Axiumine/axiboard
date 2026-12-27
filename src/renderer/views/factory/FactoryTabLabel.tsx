// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Factory tab's label in the project's tab bar: its name, and how many jobs wait for the user (a question, a decision, or a branch or pull request to merge).
import type { ReactElement } from 'react';
import { WAITING_TITLE, waitingCount } from '../../../../shared/src/factory-board-model';
import { useFactoryState } from './use-factory-state';

export function FactoryTabLabel({ projectId }: Readonly<{ projectId: string }>): ReactElement {
  const { state } = useFactoryState(projectId);
  const waiting = state ? waitingCount(state.jobs) : 0;
  return (
    <>
      Factory
      {waiting > 0 ? (
        <span className="ws-badge fx-tab-badge" title={WAITING_TITLE}>
          {waiting}
        </span>
      ) : null}
    </>
  );
}
