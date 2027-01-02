// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { useLocalSearchParams } from 'expo-router';

import { refFrom } from '@/components/gitlab/parts';
import { IssueWriter } from '@/components/issues/IssueWriter';
import { editGithubIssue, setIssuesNotice } from '@/issues/queries';

type Params = { projectId: string; folder: string; remote?: string; issueId: string; edit?: string; draftKey?: string; close?: string; reopen?: string };

/** Writing on an issue of GitHub: a comment, closing or reopening the issue with it, or a text that is there. */
export default function GithubIssueWriteScreen() {
  const { issueId, edit, draftKey, close, reopen, ...where } = useLocalSearchParams<Params>();
  const ref = refFrom(where);
  const changeState = [
    ...(close === '1'
      ? [
          { label: 'Close issue', destructive: true, params: { kind: 'close', issueId, reason: 'COMPLETED' } },
          { label: 'Close as not planned', destructive: true, params: { kind: 'close', issueId, reason: 'NOT_PLANNED' } },
        ]
      : []),
    ...(reopen === '1' ? [{ label: 'Reopen issue', params: { kind: 'reopen', issueId } }] : []),
  ];
  return (
    <IssueWriter
      service="GitHub"
      draftKey={draftKey}
      edit={edit === issueId ? 'description' : edit ? 'comment' : undefined}
      onChange={ref && issueId ? (params) => editGithubIssue(ref, params) : null}
      onDone={(text) => ref && setIssuesNotice(ref.projectId, { kind: 'ok', text })}
      comment={(body) => ({ kind: 'comment', issueId, body })}
      save={(body) => (edit === issueId ? { kind: 'body', issueId, body } : { kind: 'comment-edit', type: 'issue', id: edit, body })}
      states={changeState}
    />
  );
}
