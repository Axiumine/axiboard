// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { router } from 'expo-router';
import { useMemo } from 'react';
import { Alert } from 'react-native';

import { refParams } from '@/components/gitlab/parts';
import { BUILD_LABEL, buildRequest, issueBuildKey } from '@/factory/mark-model';
import { useFactoryMarks } from '@/factory/mark-queries';
import { useFactorySend } from '@/factory/queries';
import { githubChanges, githubEntry, githubPage, mayComment, type IssueChange, type RepoRef } from '@/issues/model';
import { editGithubIssue, reloadGithubIssues, setIssuesNotice, useGithubIssue, useIssuesNotice } from '@/issues/queries';
import { IssuePageView } from './IssuePageView';

/** An issue of GitHub: its page, with Comment and Close (as completed or as not planned) or Reopen where the account may. Each change asks first. */
export function GithubIssue({ issueRef, number, title }: { issueRef: RepoRef; number: number; title?: string }) {
  const query = useGithubIssue(issueRef, number);
  const factory = useFactoryMarks(issueRef.projectId);
  const { send } = useFactorySend(issueRef.projectId);
  // As the desktop's Start menu of an issue: the factory builds it, when it reads its issues from this repository and no job works on it.
  const buildKey = issueBuildKey(factory, issueRef.folder, number);
  const build = buildKey && factory ? [{ label: BUILD_LABEL, onPress: () => { void send(buildRequest(buildKey, factory)); } }] : [];
  const notice = useIssuesNotice(issueRef.projectId);
  const pages = query.data?.pages;
  const head = useMemo(() => pages?.find((page) => page.issue)?.issue, [pages]);
  const entries = useMemo(() => (pages ?? []).flatMap((page) => page.timeline?.items ?? []).map(githubEntry), [pages]);

  const change = async ({ title: doing, params }: IssueChange) => {
    setIssuesNotice(issueRef.projectId, { kind: 'busy', text: `${doing}…` });
    const answer = await editGithubIssue(issueRef, params);
    setIssuesNotice(issueRef.projectId, answer.ok ? { kind: 'ok', text: answer.message || 'Done.' } : { kind: 'error', text: answer.error || 'GitHub did not do it.' });
  };
  const changes = head ? githubChanges(head) : [];
  const [first] = changes;
  // One button: the question offers every way to do it.
  const closing = head && first ? [{
    label: head.state === 'OPEN' ? 'Close' : first.confirm,
    destructive: first.destructive,
    onPress: () => Alert.alert(first.title, `#${head.number} ${head.title}\n\n${first.text}`, [
      { text: 'Cancel', style: 'cancel' as const },
      ...changes.map((item) => ({ text: item.confirm, onPress: () => { change(item).catch(() => {}); } })),
    ]),
  }] : [];
  const buttons = [...build, ...closing];

  return (
    <IssuePageView
      number={number}
      title={title}
      query={query}
      loaded={!!pages}
      page={head && githubPage(head)}
      entries={entries}
      notice={notice}
      onCloseNotice={() => setIssuesNotice(issueRef.projectId, null)}
      onReload={() => reloadGithubIssues(issueRef)}
      onComment={head && mayComment(head) ? () => router.push({ pathname: '/issues/write', params: { ...refParams(issueRef), issueId: head.id } }) : undefined}
      buttons={buttons}
      service="GitHub"
    />
  );
}
