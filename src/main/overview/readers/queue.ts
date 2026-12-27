// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The project's merge queue, as the Queue tab asks for it. A project has one queue, of one repository.
import path from 'node:path';
import type { QueueSource } from '../../../../shared/src/overview/sources-queue';
import type { MergeQueueState } from '../../../common/ipc/merge-queue-api';
import type { ProjectSessions } from '../project-sessions';
import { SourceError, type SourceReader } from '../reading';

const OFF = 'The merge queue is off for this project';

function titlesOf({ items }: MergeQueueState, titleOf: ProjectSessions['titleOf']): Record<string, string> {
  const ids = new Set(items.flatMap(({ sessionId }) => sessionId ?? []));
  return Object.fromEntries(
    [...ids].flatMap((id): [string, string][] => {
      const title = titleOf(id);
      return title ? [[id, title]] : [];
    }),
  );
}

export function queueReader({ titleOf }: Pick<ProjectSessions, 'titleOf'>): SourceReader<QueueSource, 'now'> {
  return {
    kind: 'now',
    events: ['merge-queue-changed'],
    async read({ id }, { ask }) {
      const state = await ask<MergeQueueState>('get-merge-queue', id);
      if (state.unsupported !== null) return { off: state.unsupported };
      if (!state.enabled) return { off: OFF, act: { label: 'Turn on', action: { op: 'turn-on', what: 'queue' } } };
      // Without its branch it was never read: with no reason, it is about to be, and an event will say so.
      if (state.target === null && state.problem !== null) throw new SourceError(state.problem);
      return { value: { ...state, repository: state.repository && path.basename(state.repository), titles: titlesOf(state, titleOf) } };
    },
  };
}
