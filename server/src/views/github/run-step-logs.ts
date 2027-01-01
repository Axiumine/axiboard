// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The logs of a job's steps: each is read when its step is first open and finished, as GitHub gives it only then.
import { useEffect, useRef, useState } from 'react';
import { isActive, missingStepLog } from '@axiboard/shared/actions-model';
import type { RepoRef } from '@axiboard/shared/issues-model';
import type { Job } from '@axiboard/shared/remote/dto-actions';
import type { Link } from '../../link/link';
import { messageOf, useShell } from '../../ui/hooks';
import { actionsRows } from '../forges/log-model';
import { withRemote } from '../forges/repo';
import { stepId, type StepLog } from './run-job-rows';

interface Asked {
  readonly repo: RepoRef;
  readonly job: Job;
  readonly number: number;
}

async function readStep(link: Link, { repo, job, number }: Asked): Promise<StepLog> {
  try {
    const answer = await link.request('get-actions-step-log', repo.projectId, repo.folder, withRemote(repo, { jobId: job.id, step: number }));
    const missing = missingStepLog(isActive(job.status));
    if (!answer.ok) return { note: answer.pending ? missing : (answer.error ?? 'The log could not be read.') };
    const rows = actionsRows(answer.text, { prefix: stepId(number), under: [stepId(number)] });
    return rows.length ? { rows, cut: answer.truncated } : { note: missing };
  } catch (error) {
    return { note: messageOf(error) };
  }
}

interface StepLogs {
  readonly logs: ReadonlyMap<number, StepLog>;
  /** Asks again for the ones that gave no log. */
  readonly retry: () => void;
}

/** `wanted` are the finished steps that are open. */
export function useStepLogs(repo: RepoRef, job: Job, wanted: readonly number[]): StepLogs {
  const { link } = useShell();
  const [logs, setLogs] = useState<ReadonlyMap<number, StepLog>>(new Map());
  const asked = useRef(new Set<number>());
  useEffect(() => {
    for (const number of wanted.filter((one) => !asked.current.has(one))) {
      asked.current.add(number);
      void readStep(link, { repo, job, number }).then((log) => setLogs((was) => new Map(was).set(number, log)));
    }
  });
  const retry = (): void => {
    const failed = new Set([...logs].filter(([, log]) => 'note' in log).map(([number]) => number));
    for (const number of failed) asked.current.delete(number);
    setLogs((was) => new Map([...was].filter(([number]) => !failed.has(number))));
  };
  return { logs, retry };
}
