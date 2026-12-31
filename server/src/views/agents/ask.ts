// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Ask an agent: what the computer makes of the question and of the quoted text before anything is sent, and the start of
// the agent's session. The computer's own handlers mask the secrets and write the first message (src/main/agents/ask.ts).
import type { AgentAskPreview } from '../../../../src/common/ipc/agents-api';
import type { Link } from '../../link/link';
import type { Place } from '../sessions/new-model';
import { ask } from './data';

export interface Written {
  readonly profileId: string;
  readonly question: string;
  /** The quoted text; '' for none. */
  readonly text: string;
  /** The session it is asked from; null when from none. */
  readonly from: string | null;
}

/** What would be sent, with the secrets masked, and to whom. */
export interface Preview extends Written {
  readonly masked: number;
  readonly provider: string;
  readonly fromProvider: string | null;
}

export async function previewAsk(link: Link, written: Written): Promise<Preview> {
  const { profileId, from } = written;
  const masked = (selection: string): Promise<AgentAskPreview> => ask(link, 'preview-agent-ask', { profileId, selection, fromSessionId: from });
  const [question, text] = await Promise.all([masked(written.question), masked(written.text)]);
  return { profileId, from, question: question.selection, text: text.selection, masked: question.masked + text.masked, provider: text.provider, fromProvider: text.fromProvider };
}

/**
 * What launch-session takes. The agent does not get to read the session it is asked from: only the computer's window can
 * give that (launch-session takes no `continueFrom`).
 */
export async function askSpec(link: Link, preview: Preview, { place, readOnly }: { place: Place; readOnly: boolean }): Promise<Record<string, unknown>> {
  const { profileId, question, text, from } = preview;
  const { projectPath, projectId, trackId } = place;
  const ready = await ask(link, 'prepare-agent-ask', { profileId, question, selection: text, fromSessionId: from, projectId: projectId ?? null, mayRead: false, readOnly });
  // A question works where the session works: a new worktree would not have its uncommitted changes.
  const options = { ...ready.options, worktree: false, worktreeName: '' };
  return { mode: 'new', projectPath, runtime: ready.options['runtime'], options, ...(projectId ? { projectId } : {}), ...(trackId ? { trackId } : {}) };
}

export function destinationNote({ provider, fromProvider }: Preview): string {
  if (fromProvider === null) return `The text goes to ${provider}.`;
  if (fromProvider === provider) return `The text goes to ${provider}, which this session already uses.`;
  return `The text goes to ${provider}: this session uses ${fromProvider}.`;
}

export function maskedNote(masked: number): string {
  if (masked === 0) return 'No secret was found in it. Read it before you send it: not every secret can be recognised.';
  return masked === 1 ? '1 secret was masked.' : `${masked} secrets were masked.`;
}
