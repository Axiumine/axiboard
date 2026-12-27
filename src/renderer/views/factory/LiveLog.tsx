// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The live log of the stage a job runs now: the end of its log file, read again every 3 seconds while the stage runs.
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { ReactElement } from 'react';
import type { FactoryJobView } from '../../../common/factory/types';
import { factoryApi } from './api';
import { LOG_POLL_MS, liveLogText, readLiveLog } from '../../../../shared/src/factory-log-text';

type Got = { key: string; text: string } | null;

/** One read of the log of the job's stage (the rules are shared with the phone: shared/src/factory-log-text.ts). */
function readLog(projectId: string, job: Pick<FactoryJobView, 'id' | 'stage' | 'round'>, isLive: () => boolean): Promise<string | undefined> {
  return readLiveLog((name) => factoryApi().readFactoryJobFile(projectId, job.id, name), job, isLive);
}

/** The end of the log the job's stage writes (empty when it has no lines); null until the first read. Reads only while `active`. */
function useLiveLog(projectId: string, job: FactoryJobView): string | null {
  const { id, stage, round, active } = job;
  const key = `${id}:${stage}:${round}`;
  const [got, setGot] = useState<Got>(null);
  useEffect(() => {
    if (!active) return undefined;
    let live = true;
    let reading = false;
    const read = async (): Promise<void> => {
      if (reading) return;
      reading = true;
      try {
        const text = await readLog(projectId, { id, stage, round }, () => live);
        // An empty text does not take away the text of an earlier read of this stage.
        if (text === '') setGot((before) => (before?.key === key ? before : { key, text }));
        else if (text !== undefined) setGot({ key, text });
      } catch {
        // The next read tries again.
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
  }, [projectId, id, stage, round, active, key]);
  return got !== null && got.key === key ? got.text : null;
}

export function LiveLog({ projectId, job }: Readonly<{ projectId: string; job: FactoryJobView }>): ReactElement | null {
  const text = useLiveLog(projectId, job);
  const pre = useRef<HTMLPreElement | null>(null);
  // The log sticks to its end: each new text shows its last line.
  useLayoutEffect(() => {
    const box = pre.current;
    if (box) box.scrollTop = box.scrollHeight;
  }, [text]);
  if (!job.active) return null;
  return (
    <section className="fx-live" aria-label="Live log">
      <h4 className="fx-drawer-head">Live log</h4>
      <pre className="fx-live-log" ref={pre} tabIndex={0}>
        {liveLogText(text)}
      </pre>
    </section>
  );
}
