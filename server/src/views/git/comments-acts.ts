// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the list of comments does: choose them and a session, put them in its prompt or copy them, add one that was being
// written, remove one, and show one in its diff.
import { sessionName, type Listed } from '@axiboard/shared/diff-comment-list';
import type { DiffCommentSession } from '@axiboard/shared/diff-comments';
import { useRef, useState } from 'react';
import { useCopy } from '../../ui/clipboard';
import { useDrafts } from '../../ui/drafts';
import { useShell } from '../../ui/hooks';
import { plainText } from '../../ui/plain-text';
import { addComment, removeComment } from './comment-acts';
import { putComments } from './comments-put';
import { sidesOf } from './comments-reads';
import type { CommentList } from './comments-state';
import { askComment } from './scope';

interface Place {
  readonly projectId: string;
  readonly repo: string;
  /** The folder the Changes that opened the list are of; '' for all of the project. */
  readonly from: string;
}

/** Put in the prompt, once at a time; the comments stay, marked with the session they went to. */
function usePut({ chosen, request, text, session, comments, sessions }: CommentList) {
  const { link, dialogs } = useShell();
  const drafts = useDrafts();
  const busy = useRef(false);
  const [said, setSaid] = useState('');
  const put = async (): Promise<void> => {
    if (busy.current || !session || !request || !text) return;
    busy.current = true;
    setSaid('Putting them in the prompt…');
    const outcome = await putComments({ link, dialogs, drafts }, session, request);
    busy.current = false;
    setSaid(outcome.said);
    const { sessionId, title } = session;
    if (outcome.isPut) for (const { comment } of chosen) comments.store.mark(comment.id, { sessionId, title, at: Date.now() });
    sessions.reload();
  };
  return { said, put: () => void put(), canPut: Boolean(session && request && text) };
}

export function useCommentActs(list: CommentList, { projectId, repo, from }: Place) {
  const { dialogs, navigation } = useShell();
  const copy = useCopy();
  const { said, put, canPut } = usePut(list);
  const commenting = { store: list.comments.store, dialogs };
  const pickSession = async (sessions: readonly DiffCommentSession[], current: DiffCommentSession): Promise<void> => {
    const choices = sessions.map((one) => ({ id: one.sessionId, title: plainText(sessionName(one, sessions)) }));
    const id = await dialogs.pick({ title: 'Session', choices, initial: current.sessionId });
    if (id !== null) list.pick(id);
  };
  const add = ({ comment }: Listed): void => {
    if (addComment(commenting, comment, sidesOf(list.reading.data, comment.path))) list.picking.choose(comment.id);
  };
  const remove = async ({ comment }: Listed): Promise<void> => {
    if ((await removeComment(commenting, comment)) && list.listed.length === 1) navigation.close();
  };
  const show = ({ comment: { id, path }, at }: Listed): void => {
    if (!at) {
      // Not known yet is not gone.
      dialogs.notice(at === undefined ? 'Reading the diff…' : 'Its lines are not in the diff any more.');
      return;
    }
    askComment(projectId, { repo, path, where: at.side, id });
    navigation.open('git.changes', { projectId, ...(from ? { folder: from } : {}) });
  };
  return {
    said,
    put,
    canPut,
    copy: (): void => {
      copy(list.text);
    },
    pickSession: (sessions: readonly DiffCommentSession[], current: DiffCommentSession): void => void pickSession(sessions, current),
    add,
    remove: (one: Listed) => void remove(one),
    show,
  };
}

export type CommentActs = ReturnType<typeof useCommentActs>;
