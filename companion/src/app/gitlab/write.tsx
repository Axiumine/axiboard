// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { useLocalSearchParams } from 'expo-router';

import { refFrom } from '@/components/gitlab/parts';
import { CommentForm } from '@/components/issues/CommentForm';
import { IssueWriter } from '@/components/issues/IssueWriter';
import { editIssue, editMergeRequest, setGitlabNotice } from '@/gitlab/queries';
import { DESCRIPTION } from '@/issues/texts';

type Params = { projectId: string; folder: string; remote?: string; target: 'mr' | 'issue'; number: string; thread?: string; edit?: string; draftKey?: string; close?: string; reopen?: string };

/** Writing on a merge request or an issue of GitLab: a new comment, a reply to a thread of a merge request, or a text that is there. */
export default function GitlabWriteScreen() {
  const params = useLocalSearchParams<Params>();
  return params.target === 'issue' ? <OnIssue {...params} /> : <OnMergeRequest {...params} />;
}

function OnIssue({ edit, draftKey, close, reopen, ...params }: Params) {
  const ref = refFrom(params);
  const number = Number(params.number);
  const states = [...(close === '1' ? [{ label: 'Close issue', destructive: true, params: { kind: 'close', number } }] : []), ...(reopen === '1' ? [{ label: 'Reopen issue', params: { kind: 'reopen', number } }] : [])];
  return (
    <IssueWriter
      service="GitLab"
      draftKey={draftKey}
      edit={edit === DESCRIPTION ? 'description' : edit ? 'comment' : undefined}
      onChange={ref && ((change) => editIssue(ref, change))}
      onDone={(text) => ref && setGitlabNotice(ref.projectId, { kind: 'ok', text })}
      comment={(body) => ({ kind: 'comment', number, body })}
      save={(body) => (edit === DESCRIPTION ? { kind: 'body', number, body } : { kind: 'comment-edit', number, noteId: Number(edit), body })}
      states={states}
    />
  );
}

function OnMergeRequest({ thread, edit, draftKey, close, reopen, ...params }: Params) {
  const ref = refFrom(params);
  const iid = Number(params.number);
  const done = (text: string) => ref && setGitlabNotice(ref.projectId, { kind: 'ok', text });
  if (thread) {
    const reply = async (body: string) => {
      if (!ref) return 'This screen was opened without a repository.';
      const answer = await editMergeRequest(ref, { kind: 'reply', iid, discussionId: thread, body });
      if (!answer.ok) return answer.error || 'GitLab did not take it.';
      done(answer.message || 'Done.');
      return null;
    };
    return <CommentForm name="Reply" placeholder="Reply to the thread" service="GitLab" onSend={ref && reply} />;
  }
  const states = [...(close === '1' ? [{ label: 'Close merge request', destructive: true, params: { kind: 'close', iid } }] : []), ...(reopen === '1' ? [{ label: 'Reopen merge request', params: { kind: 'reopen', iid } }] : [])];
  return (
    <IssueWriter
      service="GitLab"
      subject="merge request"
      draftKey={draftKey}
      edit={edit === DESCRIPTION ? 'description' : edit ? 'comment' : undefined}
      onChange={ref && ((change) => editMergeRequest(ref, change))}
      onDone={done}
      comment={(body) => ({ kind: 'comment', iid, body })}
      save={(body) => (edit === DESCRIPTION ? { kind: 'description', iid, description: body } : { kind: 'note-edit', iid, noteId: Number(edit), body })}
      states={states}
    />
  );
}
