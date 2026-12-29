// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A project's merge queue: its state, read again when the engine says it changed, and what is asked of it.
import type { MergeQueueRemoteAction, MergeQueueStateDto } from '@axiboard/shared/remote/dto-merge-queue';
import { useLoaded, useShell, type Loaded } from '../../ui/hooks';
import { useChange, type Change } from '../forges/hooks';

/** The answer, or an error with what the computer said. */
export function succeeded<T extends object>(answer: T): Exclude<T, { error: string }> {
  if (failed(answer)) throw new Error(answer.error);
  return answer;
}

const failed = <T extends object>(answer: T): answer is Extract<T, { error: string }> => 'error' in answer && !!answer.error;

export function useQueue(projectId: string): Loaded<MergeQueueStateDto> {
  return useLoaded(`queue ${projectId}`, async (link) => succeeded(await link.request('get-merge-queue', projectId)), ['merge-queue-changed']);
}

export interface Queue {
  readonly change: Change;
  /** A retry, a cancel, an approval, a pause, or the fixer. */
  readonly act: (action: MergeQueueRemoteAction, done: string) => Promise<boolean>;
}

export function useQueueChanges(projectId: string, after: () => void): Queue {
  const { link } = useShell();
  const change = useChange(after);
  const act: Queue['act'] = (action, done) => change.send(() => link.request('merge-queue-action', projectId, action), done, 'The queue did not do it.');
  return { change, act };
}
