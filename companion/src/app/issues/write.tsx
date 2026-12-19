// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { useLocalSearchParams } from 'expo-router';

import { refFrom } from '@/components/gitlab/parts';
import { CommentForm } from '@/components/issues/CommentForm';
import { editGithubIssue, setIssuesNotice } from '@/issues/queries';

/** Writing a comment on an issue of GitHub. */
export default function GithubIssueWriteScreen() {
  const params = useLocalSearchParams<{ projectId: string; folder: string; remote?: string; issueId: string }>();
  const ref = refFrom(params);

  const send = async (text: string) => {
    if (!ref) return 'This screen was opened without a repository.';
    const answer = await editGithubIssue(ref, { kind: 'comment', issueId: params.issueId, body: text });
    if (!answer.ok) return answer.error || 'GitHub did not take it.';
    setIssuesNotice(ref.projectId, { kind: 'ok', text: answer.message || 'Done.' });
    return null;
  };

  return <CommentForm name="Comment" placeholder="Leave a comment" service="GitHub" onSend={ref && params.issueId ? send : null} />;
}
