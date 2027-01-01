// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Ask an agent: what the computer makes of the question and of the quoted text before anything is sent, and the start of
// the agent's session. The computer's own handlers mask the secrets and write the first message (src/main/agents/ask.ts).
import { askSessionName } from '@axiboard/shared/agents-ask-model';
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
  /** The action of the agent the question is of. */
  readonly actionId?: string | undefined;
  /** "It can read this session". */
  readonly mayRead: boolean;
}

/** What would be sent, with the secrets masked, and to whom. */
export interface Preview extends Written {
  readonly masked: number;
  readonly provider: string;
  readonly fromProvider: string | null;
  readonly fromTitle: string;
}

/** What the computer says of the session asked from: its name, and whether the agent can read it. */
export const aboutSession = (link: Link, profileId: string, from: string): Promise<AgentAskPreview> => ask(link, 'preview-agent-ask', { profileId, selection: '', fromSessionId: from });

export async function previewAsk(link: Link, written: Written): Promise<Preview> {
  const { profileId, from, actionId, mayRead } = written;
  const masked = (selection: string): Promise<AgentAskPreview> => ask(link, 'preview-agent-ask', { profileId, selection, fromSessionId: from });
  const [question, text] = await Promise.all([masked(written.question), masked(written.text)]);
  const { provider, fromProvider, fromTitle, canRead } = text;
  return { profileId, from, actionId, question: question.selection, text: text.selection, masked: question.masked + text.masked, provider, fromProvider, fromTitle, mayRead: mayRead && canRead };
}

/**
 * What launch-session takes. Where the user lets the agent read the session it is asked from, the computer keeps that for
 * the start of this very message (src/main/agents/ask-grants.ts): the interface never names the session to be read.
 */
export async function askSpec(link: Link, preview: Preview, { place, readOnly }: { place: Place; readOnly: boolean }): Promise<Record<string, unknown>> {
  const { profileId, question, text, from, actionId, mayRead } = preview;
  const { projectPath, projectId, trackId } = place;
  const ready = await ask(link, 'prepare-agent-ask', { profileId, question, selection: text, fromSessionId: from, projectId: projectId ?? null, mayRead, readOnly, ...(actionId ? { actionId } : {}) });
  const name = askSessionName(ready.options['initialPrompt']);
  // A question works where the session works: a new worktree would not have its uncommitted changes.
  const options = { ...ready.options, worktree: false, worktreeName: '', ...(name ? { sessionName: name } : {}) };
  return { mode: 'new', projectPath, runtime: ready.options['runtime'], options, ...(projectId ? { projectId } : {}), ...(trackId ? { trackId } : {}) };
}
