// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { useQuery } from '@tanstack/react-query';
import { useEffect, useState } from 'react';

import { act } from '@/projects/queries';
import { useCapability, useConnection } from '@/store/connection';
import { LOG_POLL_MS, LOG_TAIL_CHARS, liveLogText, readLiveLog, type FileAnswer } from '@axiboard/shared/factory-log-text';
import type { FactorySource } from '@axiboard/shared/factory-types';
import type { FactoryJobDto, FactoryJobFileDto, FactoryWorkItemDto } from '@axiboard/shared/remote/dto-factory';

// What the Factory tab reads of the computer besides the state: the work items to choose from, and the files of a job with its live
// log. Each is a read of the computer, kept in the query cache under ['factory', projectId, ...]: an action on the factory (and the
// computer's own factory-changed) reads the lists again.

type Call = (method: 'read-factory-job-file', params: unknown[]) => Promise<FactoryJobFileDto>;

/** Reads the files of one job: the names (`''`) or the text of one file, the end of it only with `tail`; the computer's refusal is an answer, not a throw. */
export function fileReader(projectId: string, jobId: string, call: Call = act): (name: string, tail?: number) => Promise<FileAnswer> {
  return async (name, tail) => {
    try {
      return await call('read-factory-job-file', [projectId, jobId, name, ...(tail === undefined ? [] : [{ tail }])]);
    } catch (err) {
      return { error: err instanceof Error ? err.message : String(err) };
    }
  };
}

/** The work items of one source, read when `enabled` (the sheet that picks them is open): plan entries, todos, or issues with the factory label. */
export function useWorkItems(projectId: string, source: FactorySource, enabled: boolean) {
  const online = useConnection((s) => s.status.state === 'online');
  const supported = useCapability('get-factory-work-items');
  return useQuery({
    queryKey: ['factory', projectId, 'work', source],
    queryFn: () => act<FactoryWorkItemDto[]>('get-factory-work-items', [projectId, source]),
    enabled: online && supported && enabled,
    // A list opened again is read again: the plan and the todos change while the sheet is closed.
    staleTime: 0,
  });
}

/** What the computer answered for a file of a job (`''` asks for the names, null `name` for nothing); null while it is on its way. `stamp` reads it again when the job changed. */
export function useJobFile(projectId: string, jobId: string, name: string | null, stamp: string): FileAnswer | null {
  const online = useConnection((s) => s.status.state === 'online');
  const query = useQuery({
    queryKey: ['factory', projectId, 'file', jobId, name, stamp],
    queryFn: () => fileReader(projectId, jobId)(name ?? ''),
    enabled: online && name !== null,
  });
  return query.data ?? null;
}

type Kept = { key: string; text: string } | null;

/**
 * The end of the log the job's stage writes, as the lines a person reads ("No output yet." and "Waiting for output…" included), read
 * again every 3 seconds while the job runs a stage and `watching` (its screen and its tab are in front). The last good text is kept
 * while a read fails; the stage changing starts the box again.
 */
export function useLiveLog(projectId: string, job: Pick<FactoryJobDto, 'id' | 'stage' | 'round' | 'active'>, watching: boolean): string {
  const { id, stage, round, active } = job;
  const key = `${id}:${stage}:${round}`;
  const [got, setGot] = useState<Kept>(null);
  useEffect(() => {
    if (!active || !watching) return undefined;
    let live = true;
    let reading = false;
    const read = async (): Promise<void> => {
      if (reading) return;
      reading = true;
      try {
        const text = await readLiveLog(fileReader(projectId, id), { stage, round }, () => live, LOG_TAIL_CHARS);
        // An empty text does not take away the text of an earlier read of this stage.
        if (text === '') setGot((before) => (before?.key === key ? before : { key, text }));
        else if (text !== undefined) setGot({ key, text });
      } finally {
        reading = false;
      }
    };
    void read();
    const timer = setInterval(() => {
      void read();
    }, LOG_POLL_MS);
    return () => {
      live = false;
      clearInterval(timer);
    };
  }, [projectId, id, stage, round, active, watching, key]);
  return liveLogText(got !== null && got.key === key ? got.text : null);
}
