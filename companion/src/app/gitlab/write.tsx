// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { useLocalSearchParams } from 'expo-router';

import { refFrom } from '@/components/gitlab/parts';
import { CommentForm } from '@/components/issues/CommentForm';
import { editIssue, editMergeRequest, setGitlabNotice } from '@/gitlab/queries';

/** Writing on a merge request or an issue of GitLab: a new comment, or a reply to a thread of a merge request. */
export default function GitlabWriteScreen() {
  const params = useLocalSearchParams<{ projectId: string; folder: string; remote?: string; target: 'mr' | 'issue'; number: string; thread?: string }>();
  const ref = refFrom(params);
  const number = Number(params.number);
  const reply = !!params.thread;

  const send = async (text: string) => {
    if (!ref) return 'This screen was opened without a repository.';
    const answer = params.target === 'issue'
      ? await editIssue(ref, { kind: 'comment', number, body: text })
      : await editMergeRequest(ref, reply ? { kind: 'reply', iid: number, discussionId: params.thread, body: text } : { kind: 'comment', iid: number, body: text });
    if (!answer.ok) return answer.error || 'GitLab did not take it.';
    setGitlabNotice(ref.projectId, { kind: 'ok', text: answer.message || 'Done.' });
    return null;
  };

  return <CommentForm name={reply ? 'Reply' : 'Comment'} placeholder={reply ? 'Reply to the thread' : 'Leave a comment'} service="GitLab" onSend={ref ? send : null} />;
}
