// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The review of a project's agent setup: what changed since it was last reviewed, the lines it shows, and the yes.
import { LEFT_OUT_NOTE, NOTHING_CHANGED, SECRET_NOTE, leavesOut, setupFileNotes, setupLineText } from '@axiboard/shared/agent-setup-text';
import type { AgentSetupChanges, AgentSetupFile } from '../../../../src/common/ipc/agent-setup-api';
import type { Link } from '../../link/link';
import { act } from '../../ui/act';

export type SetupReview = Extract<AgentSetupChanges, { ok: true }>;

export type ReviewTone = 'heading' | 'note' | 'warning' | 'added' | 'removed' | 'changed';

export interface ReviewLine {
  /** Its place in the review. */
  readonly id: string;
  readonly tone: ReviewTone;
  readonly text: string;
}

type Line = Omit<ReviewLine, 'id'>;

const TONES: Readonly<Record<AgentSetupFile['lines'][number]['sign'], ReviewTone>> = { '+': 'added', '-': 'removed', '~': 'changed' };

/** As the window reads it, with the lines of local.sh: who sits here sits at this computer. */
export async function readReview(link: Link, projectId: string): Promise<SetupReview> {
  const answer = await link.computer('get-agent-setup-changes', projectId);
  if (!answer.ok) throw new Error(answer.error || 'The setup could not be read.');
  return answer;
}

/** Marks what was read as reviewed; 'changed' when the setup is no longer what was read. */
export async function acceptReview(link: Link, projectId: string, hash: string): Promise<'reviewed' | 'changed'> {
  try {
    await act(link, 'accept-agent-setup', projectId, hash);
  } catch (error) {
    if (error instanceof Error && error.message === 'CHANGED') return 'changed';
    throw error;
  }
  return 'reviewed';
}

function fileLines(file: AgentSetupFile): Line[] {
  return [{ tone: 'heading', text: `${file.path} ${file.status}` }, ...setupFileNotes(file).map((text): Line => ({ tone: 'note', text })), ...file.lines.map((line): Line => ({ tone: TONES[line.sign], text: setupLineText(line) }))];
}

/** The files that can be opened: a removed one is not there, and what stands for a folder's further files is no file. */
export const openableFiles = (files: readonly AgentSetupFile[]): AgentSetupFile[] => files.filter(({ status, path }) => status !== 'removed' && !path.endsWith('/'));

/** The review from the top: the project, what is hidden, then each file. */
export function reviewLines({ project, files }: SetupReview): ReviewLine[] {
  const head: Line[] = project ? [{ tone: 'heading', text: project }] : [];
  head.push({ tone: 'note', text: SECRET_NOTE });
  if (leavesOut(files)) head.push({ tone: 'warning', text: LEFT_OUT_NOTE });
  if (!files.length) head.push({ tone: 'note', text: NOTHING_CHANGED });
  return [...head, ...files.flatMap(fileLines)].map((line, at) => ({ ...line, id: String(at) }));
}
