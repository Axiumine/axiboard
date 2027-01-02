// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The comments into the prompt of a session, never sent: the box of its Chat, in this window or in the main one, else its
// terminal, where the main process types them once nobody is about to press Enter (main/app/draft-into.ts).
import type { DiffCommentsRequest } from '../../../common/diff-comments';
import type { DiffCommentsDraft } from '../../../common/ipc/diff-comments-api';
import { textIn } from '../../../common/unknown-values';
import { getChatDraft } from '../chat/chat-drafts';
import { holdsChat, insertFromElsewhere } from '../chat/chat-insert';

export interface PutTo {
  sessionId: string;
  title: string;
}

export interface PutOutcome {
  isPut: boolean;
  /** What to tell the user. */
  said: string;
}

async function asked(sessionId: string, how: 'type' | 'draft', request: DiffCommentsRequest): Promise<DiffCommentsDraft> {
  const answer = await window.api.draftDiffComments(sessionId, how, request);
  if ('error' in answer) throw new Error(answer.error);
  return answer;
}

const inPrompt = (title: string, isAdded: boolean): PutOutcome => ({ isPut: true, said: isAdded ? `Added after what was already in the prompt of “${title}”. Not sent.` : `It is in the prompt of “${title}”, not sent.` });

async function put({ sessionId, title }: PutTo, request: DiffCommentsRequest): Promise<PutOutcome> {
  const { text } = await asked(sessionId, 'draft', request);
  if (holdsChat(sessionId)) {
    const isAdded = getChatDraft(sessionId).trim() !== '';
    insertFromElsewhere(sessionId, text, 'text');
    return inPrompt(title, isAdded);
  }
  // Only the main window knows that it shows the session as a Chat, which hides the terminal, and what is in its box.
  if (await window.api.insertInChat(sessionId, text, 'text')) return { isPut: true, said: `It is in the Chat of “${title}”, not sent.` };
  return inPrompt(title, (await asked(sessionId, 'type', request)).isAdded);
}

export async function putComments(to: PutTo, request: DiffCommentsRequest): Promise<PutOutcome> {
  try {
    return await put(to, request);
  } catch (error) {
    return { isPut: false, said: textIn(error) };
  }
}
