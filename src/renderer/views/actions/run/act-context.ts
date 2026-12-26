// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What a click on the run page or the job page works with.
import type { Store } from './store';
import type { ConfirmRequest, PendingDeployment, RunAnswer, RunInfo, RunViewProps } from './types';

export interface ActContext {
  readonly store: Store;
  readonly repoPath: string;
  readonly page: RunViewProps['page'];
  readonly host: RunViewProps['host'];
  readonly repo: RunViewProps['repo'];
  readonly canWrite: boolean;
  /** The run on screen, when it was read. */
  readonly run: RunInfo | null;
  /** All that was read with it. */
  readonly entryData: RunAnswer | null;
  readonly repaint: () => void;
  readonly loadStepLog: (jobId: number, step: number) => Promise<void>;
  readonly confirm: (request: ConfirmRequest) => void;
  readonly review: (run: RunInfo, pending: PendingDeployment[]) => void;
  readonly saveLog: (extra: Record<string, unknown>) => Promise<void>;
  readonly saveArtifact: (runId: number, name: string) => Promise<void>;
}

/** What a `data-act` does. */
export type Act = (ctx: ActContext, target: HTMLElement) => void;
