// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the list of comments reads while it is open: where each comment is now, the sessions they can go to, and the
// message as the main process makes it.
import { useCallback, useEffect, useState, useSyncExternalStore } from 'react';
import type { DiffCommentsRequest, SentDiffComment } from '../../../common/diff-comments';
import type { DiffCommentSession } from '../../../common/ipc/diff-comments-api';
import { textIn } from '../../../common/unknown-values';
import { useGlobalEvent } from '../sidebar/owner-document';
import { placeIn, startOf } from './anchor';
import { commentsStore, type KeptComment } from './comments-store';
import type { DiffSource } from './diff-source';

export interface Listed {
  comment: KeptComment;
  at: ReturnType<typeof placeIn>;
}

/** As in the diffs: by file, then by line, with a line taken away before the one in its place. */
function inOrder(a: Listed, b: Listed): number {
  const [one, other] = [a.at ?? a.comment, b.at ?? b.comment];
  return a.comment.path.localeCompare(b.comment.path) || startOf(one) - startOf(other) || Number(one.new !== null) - Number(other.new !== null);
}

/** The comments of a repository by file, and how many the project has on its others. */
export function useListed(projectId: string, repo: string, source: DiffSource): { listed: Listed[]; elsewhere: number } {
  const store = commentsStore(projectId);
  const all = useSyncExternalStore(store.subscribe, store.list, store.list);
  useSyncExternalStore(source.subscribe, source.version, source.version);
  const here = all.filter((one) => one.repo === repo);
  useEffect(() => {
    for (const path of new Set(here.map((one) => one.path))) source.request(path);
  });
  const listed = here.map((comment) => ({ comment, at: placeIn(comment, source.sides(comment.path)) }));
  listed.sort(inOrder);
  return { listed, elsewhere: all.length - here.length };
}

/** A comment as it goes: with the numbers its lines have now. Null while the diff that tells is being read. */
export function sentOf({ comment, at }: Listed): SentDiffComment | null {
  if (at === undefined) return null;
  const { path, from, where, old, new: now, code, more, text } = comment;
  const place = at ? { where: at.side, old: at.old, new: at.new } : { where, old, new: now };
  return { path, ...(from !== undefined && { from }), ...place, code, more, text, isOutdated: !at };
}

/** The sessions running now, read again when the user comes back to this window. */
export function useSessions(projectId: string, repo: string) {
  const [read, setRead] = useState<{ sessions: DiffCommentSession[] | null; error: string }>({ sessions: null, error: '' });
  const reload = useCallback(async (): Promise<void> => {
    const answer = await window.api.getDiffCommentSessions(projectId, repo).catch((error: unknown) => ({ error: textIn(error) }));
    setRead((before) => ('error' in answer ? { ...before, error: answer.error } : { sessions: answer, error: '' }));
  }, [projectId, repo]);
  useEffect(() => void reload(), [reload]);
  useGlobalEvent('window', 'focus', () => void reload());
  return { ...read, reload };
}

/** The message of these comments for a session; '' until it is made, and with an error in its place when it cannot be. */
export function useMessage(sessionId: string | null, request: DiffCommentsRequest | null): { text: string; error: string } {
  const [made, setMade] = useState({ key: '', text: '', error: '' });
  const key = JSON.stringify([sessionId, request]);
  useEffect(() => {
    if (!request) return undefined;
    let isCurrent = true;
    const show = (text: string, error: string): void => {
      if (isCurrent) setMade({ key, text, error });
    };
    window.api.draftDiffComments(sessionId, 'copy', request).then(
      (answer) => ('error' in answer ? show('', answer.error) : show(answer.text, '')),
      (error: unknown) => show('', textIn(error)),
    );
    return () => {
      isCurrent = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- by what is asked: the request is another object at every draw
  }, [key]);
  return request && made.key === key ? made : { text: '', error: '' };
}
