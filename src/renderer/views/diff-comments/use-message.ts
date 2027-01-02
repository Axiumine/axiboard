// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the list of comments reads while it is open: where each comment is now, the sessions they can go to, and the
// message as the main process makes it.
import { useCallback, useEffect, useState, useSyncExternalStore } from 'react';
import { listOf, type Listed } from '../../../../shared/src/diff-comment-list';
import type { DiffCommentsRequest } from '../../../common/diff-comments';
import type { DiffCommentSession } from '../../../common/ipc/diff-comments-api';
import { textIn } from '../../../common/unknown-values';
import { useGlobalEvent } from '../sidebar/owner-document';
import { commentsStore } from './comments-store';
import type { DiffSource } from './diff-source';

/** The comments of a repository by file, and how many the project has on its others. */
export function useListed(projectId: string, repo: string, source: DiffSource): { listed: Listed[]; elsewhere: number } {
  const store = commentsStore(projectId);
  const all = useSyncExternalStore(store.subscribe, store.list, store.list);
  useSyncExternalStore(source.subscribe, source.version, source.version);
  const named = all.map((one) => (one.repo === repo ? source.renamed(one) : one));
  useEffect(() => {
    for (const { path, where } of named.filter((one) => one.repo === repo)) source.request(path, where);
  });
  return listOf(named, repo, source.sides);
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
