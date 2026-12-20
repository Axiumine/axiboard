// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The live log of the stage a job runs now: the end of its log file, read again every 3 seconds while the stage runs.
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { ReactElement } from 'react';
import type { FactoryJobView } from '../../../common/factory/types';
import { factoryApi } from './api';
import { liveLogName, logTail } from '../../../../shared/src/factory-log-text';

export const LOG_POLL_MS = 3000;

type Got = { key: string; text: string } | null;

/**
 * One read of the log of the job's stage: what to keep, `undefined` to leave what is kept (a read that cannot be made, or one
 * that came after the view went), or the empty text when there is no log file yet or none with a line (which the view tells
 * from a read that has not come back).
 */
async function readLog(projectId: string, job: Pick<FactoryJobView, 'id' | 'stage' | 'round'>, isLive: () => boolean): Promise<string | undefined> {
  const listed = await factoryApi().readFactoryJobFile(projectId, job.id, '');
  if (!isLive() || 'error' in listed) return undefined;
  const name = liveLogName(listed.names, job.stage, job.round);
  const file = name === null ? null : await factoryApi().readFactoryJobFile(projectId, job.id, name);
  if (!isLive() || (file !== null && 'error' in file)) return undefined;
  return file === null || file.text === null ? '' : logTail(file.text).join('\n');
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
        if (text === '') setGot(before => (before?.key === key ? before : { key, text }));
        else if (text !== undefined) setGot({ key, text });
      } catch {
        // The next read tries again.
      } finally {
        reading = false;
      }
    };
    void read();
    const timer = setInterval(() => { void read(); }, LOG_POLL_MS);
    return () => { live = false; clearInterval(timer); };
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
      <pre className="fx-live-log" ref={pre} tabIndex={0}>{text === '' ? 'No output yet.' : text ?? 'Waiting for output…'}</pre>
    </section>
  );
}
