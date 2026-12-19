// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// pipeline-downloads.ts — the two files the Pipelines view saves: a job's log as plain text, and a job's artifacts as
// the zip GitLab keeps. The desktop only: main asks where, with the system's own dialog, and passes the file here.

import fs from 'fs';
import path from 'path';
import { projectEndpoint } from './api';
import { trace, withoutStamps } from './pipeline-job';
import { getBytes } from './pipeline-raw';
import { isId, rec, textOrNull } from './pipelines-common';
import type { Failed } from './pipelines-common';
import { targetFor } from './pipelines-target';

export interface Saved {
  ok: true;
  path: string;
  message: string;
}

const ARTIFACTS_TIMEOUT_MS = 10 * 60_000;
// eslint-disable-next-line no-control-regex -- the escape character that starts a colour or cursor code
const ESCAPES = /\x1b\[[0-9;?]*[A-Za-z]/g;
// The mark of the runner: a name, and its options in brackets. Both are short, and bounded: a pattern that may run to the
// end of the line from every `section_start:` takes a time that grows with the square of a log a pipeline writes as it likes.
const SECTIONS = /section_(?:start|end):\d+:[\w.-]{1,200}(?:\[[^\]\r\n]{0,200}]|)\r/g;

/** A job's log as plain text: no colour codes, no section marks, one line each. */
export function plainLog(text: string): string {
  return withoutStamps(text).replace(ESCAPES, '').replace(SECTIONS, '').replace(/\r\n/g, '\n');
}

/** The file a caller names: an absolute path, as the system's dialog gives it. */
function fileOf(opts: unknown): string | null {
  const { filePath } = rec(opts);
  return typeof filePath === 'string' && path.isAbsolute(filePath) ? filePath : null;
}

/** A job's log, whole, as plain text into `filePath` (a file the user picked). */
export async function saveLog(dir: string, opts: unknown = {}): Promise<Saved | Failed> {
  const filePath = fileOf(opts);
  if (!filePath) return { error: 'Not a file', code: 'bad-request' };
  const log = await trace(dir, opts);
  if (!log.ok) return log;
  await fs.promises.writeFile(filePath, plainLog(log.data.toString('utf8')));
  return { ok: true, path: filePath, message: 'Saved the job\'s log.' };
}

/** A job's artifacts, as GitLab zips them, into `filePath` (a file the user picked). */
export async function saveArtifacts(dir: string, opts: unknown = {}): Promise<Saved | Failed> {
  const filePath = fileOf(opts);
  if (!filePath) return { error: 'Not a file', code: 'bad-request' };
  const { jobId, remote } = rec(opts);
  if (!isId(jobId)) return { error: 'Not a job', code: 'bad-request' };
  const { target, failure } = await targetFor(dir, textOrNull(remote));
  if (failure) return failure;
  const answer = await getBytes(target, projectEndpoint(target, `/jobs/${jobId}/artifacts`), ARTIFACTS_TIMEOUT_MS);
  if (!answer.ok) return answer.code === 'not-found' ? { error: 'GitLab has no artifacts for this job: they expired, or were deleted.', code: 'not-found' } : answer;
  await fs.promises.writeFile(filePath, answer.data);
  return { ok: true, path: filePath, message: 'Saved the job\'s artifacts.' };
}
