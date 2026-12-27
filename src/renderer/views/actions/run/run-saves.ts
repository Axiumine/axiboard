// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Saving what a run made to the computer: its logs and its artifacts.
import * as React from 'react';
import { actApi } from './act-api';
import type { CallOptions } from './run-reading';
import type { RunViewProps } from './types';

interface Saved {
  message?: string;
  cancelled?: boolean;
}

interface Saves {
  readonly saveLog: (extra: Record<string, unknown>) => Promise<void>;
  readonly saveArtifact: (runId: number, name: string) => Promise<void>;
}

export function useRunSaves(projectId: string, repoPath: string, opts: CallOptions, host: RunViewProps['host']): Saves {
  const saveLog = React.useCallback(
    async (extra: Record<string, unknown>) => {
      const result = await actApi<Saved>('saveActionsLog', projectId, repoPath, opts(extra));
      if (result.cancelled) return;
      host.notice(result.ok ? { kind: 'ok', text: result.message || 'Saved.' } : { kind: 'error', text: result.error || 'The log could not be saved.' });
    },
    [projectId, repoPath, opts, host],
  );

  const saveArtifact = React.useCallback(
    async (runId: number, name: string) => {
      host.notice({ kind: 'busy', text: `Downloading ${name}…` });
      const result = await actApi<Saved>('saveActionsArtifact', projectId, repoPath, opts({ runId, name }));
      if (result.cancelled) {
        host.notice(null);
        return;
      }
      host.notice(result.ok ? { kind: 'ok', text: result.message || 'Downloaded.' } : { kind: 'error', text: result.error || 'The artifact could not be downloaded.' });
    },
    [projectId, repoPath, opts, host],
  );

  return { saveLog, saveArtifact };
}
