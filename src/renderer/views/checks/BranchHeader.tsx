// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The button of the header of the session on screen: "3 things to look at" about its branch.
import type { ReactElement } from 'react';
import { findingsCount } from '../../../common/checks/findings-text';
import { sessionMap } from '../../app/shell/state';
import { sessionInFront } from '../../state/claude-accounts';
import { useValue } from '../../state/useStore';
import { openInBody } from '../dialogs/open-in-body';
import { BranchDialog } from './BranchDialog';
import { useBranchReport } from './branch-report';

function titleOf(count: number): string {
  if (!count) return 'Tests changed';
  return count === 1 ? '1 thing to look at' : `${count} things to look at`;
}

export function BranchHeader(): ReactElement | null {
  const inFront = useValue(sessionInFront);
  const sessionId = inFront && sessionMap().get(inFront)?.type !== 'terminal' ? inFront : null;
  const [{ report }, reload] = useBranchReport(sessionId);
  if (!sessionId || !report) return null;
  const count = findingsCount(report);
  if (!count && !report.testFiles.length && !report.removedTests.length) return null;
  const title = titleOf(count);
  const open = (): void => {
    reload();
    openInBody((close) => <BranchDialog sessionId={sessionId} report={report} title={title} onClose={close} />);
  };
  return (
    <button type="button" className={`ws-btn ws-btn--sm agp-check-btn${count ? ' has-findings' : ''}`} title="What this branch changed" onClick={open}>
      {title}
    </button>
  );
}
