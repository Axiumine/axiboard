// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the list of comments reads while it is on screen: where each comment is now, the running sessions they can go to,
// and the message as the engine makes it. And which comments are chosen, and to whom they go.
import { isNew, listOf, renamed, requestOf, sessionOf, type Listed } from '@axiboard/shared/diff-comment-list';
import type { DiffCommentSession } from '@axiboard/shared/diff-comments';
import { splitVcsId } from '@axiboard/shared/vcs-id';
import { useState } from 'react';
import type { Link } from '../../link/link';
import { useLoaded, type Loaded } from '../../ui/hooks';
import { useComments, useReread, type Comments } from './comments-data';
import { draftOf } from './comments-put';
import { sidesOf, useSides, type FileSides } from './comments-reads';
import type { Versions } from './vcs';

/** A session that starts, ends or changes what it does is read again. */
const SESSION_EVENTS = ['cli-busy-state', 'session-detected', 'process-exited', 'session-forked'] as const;

function useSessions(projectId: string, repo: string): Loaded<DiffCommentSession[]> {
  const read = async (link: Link): Promise<DiffCommentSession[]> => {
    const answer = await link.computer('get-diff-comment-sessions', splitVcsId(projectId).projectId, repo);
    if ('error' in answer) throw new Error(answer.error);
    return answer;
  };
  return useLoaded(`comment-sessions:${projectId}\n${repo}`, read, SESSION_EVENTS);
}

/** Those never sent are chosen when the list opens. */
function useChosen({ kept }: Comments, repo: string) {
  const [chosen, setChosen] = useState<ReadonlySet<string>>(() => new Set(kept.filter((comment) => comment.repo === repo && isNew({ comment, at: undefined })).map((comment) => comment.id)));
  const choose = (id: string): void => setChosen((was) => new Set([...was, id]));
  const toggle = (id: string): void => setChosen((was) => new Set(was.has(id) ? [...was].filter((one) => one !== id) : [...was, id]));
  return { chosen, choose, toggle };
}

/** The message of the chosen comments for a session; '' until it is made. */
function useMessage(sessionId: string | null, request: ReturnType<typeof requestOf>['request'], isReady: boolean): Loaded<string> {
  const asked = isReady ? request : null;
  return useLoaded(`comment-message:${JSON.stringify([sessionId, asked])}`, async (link) => (asked ? (await draftOf(link, sessionId, 'copy', asked)).text : ''));
}

const readingFiles = ({ kept }: Comments, versions: Versions, repo: string) => (versions.ready ? kept.filter((one) => one.repo === repo).map(({ path, from, where }) => ({ path, from, where })) : []);

/** A comment under the name its file has now, where the sides of its repository are read. */
function underItsName(one: Comments['kept'][number], repo: string, read: FileSides | undefined): Comments['kept'][number] {
  if (one.repo !== repo || !read) return one;
  return renamed(one, one.where === 'branch' ? read.branch : read.own);
}

/** Each under the name its file has now. */
function listedFrom(comments: Comments, repo: string, read: FileSides | undefined): { listed: Listed[]; elsewhere: number } {
  const named = comments.kept.map((one) => underItsName(one, repo, read));
  return listOf(named, repo, (path) => sidesOf(read, path));
}

export function useCommentList(projectId: string, versions: Versions, repo: string) {
  const comments = useComments(projectId);
  useReread(comments.store);
  const read = useSides({ id: versions.id, repo }, readingFiles(comments, versions, repo));
  const { listed, elsewhere } = listedFrom(comments, repo, read.data);
  const picking = useChosen(comments, repo);
  const sessions = useSessions(projectId, repo);
  const [picked, setPicked] = useState<string | null>(null);
  const session = sessionOf(sessions.data ?? [], picked, listed);
  const chosen = listed.filter((one) => picking.chosen.has(one.comment.id) && one.comment.text);
  const { request, why } = requestOf(repo, chosen);
  const message = useMessage(session?.sessionId ?? null, request, !sessions.loading || sessions.data !== undefined);
  const text = message.data ?? '';
  return { comments, listed, elsewhere, picking, sessions, session, pick: setPicked, chosen, request, why, message, text, reading: read };
}

export type CommentList = ReturnType<typeof useCommentList>;
