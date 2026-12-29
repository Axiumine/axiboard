// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The review of a project's agent setup: what changed since it was last reviewed, the lines it shows, and the yes.
import { LEFT_OUT_NOTE, NOTHING_CHANGED, SECRET_NOTE, leavesOut, setupFileNotes, setupLineText } from '@axiboard/shared/agent-setup-text';
import type { DeviceAgentSetupChanges, DeviceAgentSetupFile } from '@axiboard/shared/remote/dto-agent-setup';
import type { Link } from '../../link/link';
import { answered } from '../installers/data';

export type SetupReview = Extract<DeviceAgentSetupChanges, { ok: true }>;

export type ReviewTone = 'heading' | 'note' | 'warning' | 'added' | 'removed' | 'changed';

export interface ReviewLine {
  readonly tone: ReviewTone;
  readonly text: string;
}

const TONES: Readonly<Record<DeviceAgentSetupFile['lines'][number]['sign'], ReviewTone>> = { '+': 'added', '-': 'removed', '~': 'changed' };

export async function readReview(link: Link, projectId: string): Promise<SetupReview> {
  const answer = await link.request('get-agent-setup-changes', projectId);
  if (!answer.ok) throw new Error(answer.error);
  return answer;
}

/** Marks what was read as reviewed; 'changed' when the setup is no longer what was read. */
export async function acceptReview(link: Link, projectId: string, hash: string): Promise<'reviewed' | 'changed'> {
  const done = await link.request('accept-agent-setup', projectId, hash);
  if (done.error === 'CHANGED') return 'changed';
  answered(done, 'Not marked as reviewed');
  return 'reviewed';
}

function fileLines(file: DeviceAgentSetupFile): ReviewLine[] {
  return [{ tone: 'heading', text: `${file.path} ${file.status}` }, ...setupFileNotes(file).map((text): ReviewLine => ({ tone: 'note', text })), ...file.lines.map((line): ReviewLine => ({ tone: TONES[line.sign], text: setupLineText(line) }))];
}

/** The review from the top: the project, what is hidden, then each file. */
export function reviewLines({ project, files }: SetupReview): ReviewLine[] {
  const head: ReviewLine[] = project ? [{ tone: 'heading', text: project }] : [];
  head.push({ tone: 'note', text: SECRET_NOTE });
  if (leavesOut(files)) head.push({ tone: 'warning', text: LEFT_OUT_NOTE });
  if (!files.length) head.push({ tone: 'note', text: NOTHING_CHANGED });
  return [...head, ...files.flatMap(fileLines)];
}
