// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The end of the log that the job's stage writes, read again while the job runs a stage.
import { LOG_POLL_MS, LOG_TAIL_CHARS, liveLogText, readLiveLog, type FileAnswer } from '@axiboard/shared/factory-log-text';
import type { FactoryJobDto } from '@axiboard/shared/remote/dto-factory';
import { useEffect, useState } from 'react';
import { messageOf, useShell } from '../../ui/hooks';
import type { Link } from '../../link/link';

/** Reads the files of one job: the names (`''`) or one file, its end only with `tail`; a refusal is an answer. */
export function fileReader(link: Link, projectId: string, jobId: string): (name: string, tail?: number) => Promise<FileAnswer> {
  return async (name, tail) => {
    try {
      return await link.request('read-factory-job-file', projectId, jobId, name, ...(tail === undefined ? [] : [{ tail }]));
    } catch (error) {
      return { error: messageOf(error) };
    }
  };
}

export function useLiveLog(projectId: string, job: Pick<FactoryJobDto, 'id' | 'stage' | 'round' | 'active'>, watching: boolean): string {
  const { link } = useShell();
  const { id, stage, round, active } = job;
  const key = `${id}:${stage}:${round}`;
  const [got, setGot] = useState<{ key: string; text: string } | null>(null);
  useEffect(() => {
    if (!active || !watching) return undefined;
    let live = true;
    let reading = false;
    const read = async (): Promise<void> => {
      if (reading) return;
      reading = true;
      try {
        const text = await readLiveLog(fileReader(link, projectId, id), { stage, round }, () => live, LOG_TAIL_CHARS);
        // An empty text does not take away the text of an earlier read of this stage.
        if (text === '') setGot((before) => (before?.key === key ? before : { key, text }));
        else if (text !== undefined) setGot({ key, text });
      } finally {
        reading = false;
      }
    };
    void read();
    const timer = setInterval(() => void read(), LOG_POLL_MS);
    return () => {
      live = false;
      clearInterval(timer);
    };
  }, [link, projectId, id, stage, round, active, watching, key]);
  return liveLogText(got?.key === key ? got.text : null);
}
