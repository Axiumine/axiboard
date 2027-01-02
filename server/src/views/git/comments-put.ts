// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The comments into the prompt of a session, never sent: the engine pastes them in its terminal with no Enter, once
// nobody is about to press one (src/main/app/draft-into.ts), and nothing is typed into a question (ui/session-input.ts).
// With OpenCode they go in the box of its Chat, after what is there.
import { inPromptText } from '@axiboard/shared/diff-comment-words';
import type { DiffCommentSession, DiffCommentsRequest } from '@axiboard/shared/diff-comments';
import type { Link } from '../../link/link';
import { chatDraft, type Drafts } from '../../ui/drafts';
import { messageOf } from '../../ui/hooks';
import { plainText } from '../../ui/plain-text';
import { typeInto, type Typist } from '../../ui/session-input';
import { cliName } from '../agents/model';

export interface PutOutcome {
  readonly isPut: boolean;
  /** What to tell the user; '' when it was told already. */
  readonly said: string;
}

export interface Putting extends Typist {
  readonly drafts: Drafts;
}

/** The message as the engine makes it; what it refuses is thrown. */
export async function draftOf(link: Link, sessionId: string | null, how: 'type' | 'draft' | 'copy', request: DiffCommentsRequest): Promise<{ text: string; isAdded: boolean }> {
  const answer = await link.computer('draft-diff-comments', sessionId, how, request);
  if ('error' in answer) throw new Error(answer.error);
  return answer;
}

/** With what is in the Chat box already, they go on a line of their own. */
async function intoChat({ link, drafts }: Putting, { sessionId, title }: DiffCommentSession, request: DiffCommentsRequest): Promise<PutOutcome> {
  const { text } = await draftOf(link, sessionId, 'draft', request);
  const was = drafts.read(chatDraft(sessionId));
  drafts.keep(chatDraft(sessionId), was.trim() ? `${was.trimEnd()}\n${text}` : text);
  return { isPut: true, said: `It is in the Chat of “${plainText(title)}”, not sent.` };
}

async function intoPrompt({ link }: Putting, { sessionId, title }: DiffCommentSession, request: DiffCommentsRequest): Promise<PutOutcome> {
  const { isAdded } = await draftOf(link, sessionId, 'type', request);
  return { isPut: true, said: inPromptText(plainText(title), isAdded) };
}

export async function putComments(putting: Putting, session: DiffCommentSession, request: DiffCommentsRequest): Promise<PutOutcome> {
  let outcome: PutOutcome = { isPut: false, said: '' };
  const run = async (way: typeof intoChat): Promise<void> => {
    try {
      outcome = await way(putting, session, request);
    } catch (error) {
      outcome = { isPut: false, said: plainText(messageOf(error)) };
    }
  };
  if (session.cli === 'opencode') await run(intoChat);
  else await typeInto(putting, { current: session.sessionId, cli: cliName(session.cli) }, () => run(intoPrompt));
  return outcome;
}
