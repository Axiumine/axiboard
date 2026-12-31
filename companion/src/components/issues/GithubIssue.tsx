// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { router } from 'expo-router';
import { useMemo, useState } from 'react';
import { Alert } from 'react-native';

import { refParams } from '@/components/gitlab/parts';
import { BUILD_LABEL, buildRequest, issueBuildKey } from '@/factory/mark-model';
import { useFactoryMarks } from '@/factory/mark-queries';
import { useFactorySend } from '@/factory/queries';
import { githubChanges, githubEntry, githubPage, mayComment, type IssueChange, type RepoRef } from '@/issues/model';
import { editGithubIssue, reloadGithubIssues, setIssuesNotice, useGithubIssue, useIssuesNotice } from '@/issues/queries';
import { useGoneRow } from '@/overview/gone-rows';
import { TextPrompt } from '@/components/TextPrompt';
import { GithubIssueSide } from './GithubIssueSide';
import { IssuePageView } from './IssuePageView';
import { useStartOnItem } from '@/components/project/useStartOnItem';
import { githubIssuePrompt, issueKey } from '@axiboard/shared/forge-prompts';

/** An issue of GitHub: its page, with Comment and Close (as completed or as not planned) or Reopen where the account may. Each change asks first. */
export function GithubIssue({ issueRef, number, title }: { issueRef: RepoRef; number: number; title?: string }) {
  const query = useGithubIssue(issueRef, number);
  const factory = useFactoryMarks(issueRef.projectId);
  const { send } = useFactorySend(issueRef.projectId);
  // As the desktop's Start menu of an issue: the factory builds it, when it reads its issues from this repository and no job works on it.
  const buildKey = issueBuildKey(factory, issueRef.folder, number);
  const build =
    buildKey && factory
      ? [
          {
            label: BUILD_LABEL,
            onPress: () => {
              void send(buildRequest(buildKey, factory));
            },
          },
        ]
      : [];
  const notice = useIssuesNotice(issueRef.projectId);
  const pages = query.data?.pages;
  const head = useMemo(() => pages?.find((page) => page.issue)?.issue, [pages]);
  useGoneRow(issueRef.projectId, { kind: 'issue', repoPath: issueRef.folder, id: number }, query.isLoadingError || (!!head && head.state !== 'OPEN'));
  const entries = useMemo(() => (pages ?? []).flatMap((page) => page.timeline?.items ?? []).map(githubEntry), [pages]);

  const [renaming, setRenaming] = useState(false);
  const change = async ({ title: doing, params }: Pick<IssueChange, 'title' | 'params'>) => {
    setIssuesNotice(issueRef.projectId, { kind: 'busy', text: `${doing}…` });
    const answer = await editGithubIssue(issueRef, params);
    setIssuesNotice(issueRef.projectId, answer.ok ? { kind: 'ok', text: answer.message || 'Done.' } : { kind: 'error', text: answer.error || 'GitHub did not do it.' });
  };
  const changes = head ? githubChanges(head) : [];
  const [first] = changes;
  // One button: the question offers every way to do it.
  const closing =
    head && first
      ? [
          {
            label: head.state === 'OPEN' ? 'Close' : first.confirm,
            destructive: first.destructive,
            onPress: () =>
              Alert.alert(first.title, `#${head.number} ${head.title}\n\n${first.text}`, [
                { text: 'Cancel', style: 'cancel' as const },
                ...changes.map((item) => ({
                  text: item.confirm,
                  onPress: () => {
                    change(item).catch(() => {});
                  },
                })),
              ]),
          },
        ]
      : [];
  const rename = head?.can.update ? [{ label: 'Edit title', onPress: () => setRenaming(true) }] : [];
  const onItem = useStartOnItem(issueRef.projectId);
  // The repository's name is in the issue's address: the answer of one issue does not say it apart.
  const nameWithOwner = head ? /^https:\/\/[^/]+\/([^/]+\/[^/]+)\/issues\/\d+$/.exec(head.url)?.[1] : undefined;
  const session =
    onItem.start && head && nameWithOwner
      ? [
          {
            label: 'Start a session',
            onPress: () => onItem.start?.({ title: `#${head.number} ${head.title}`, prompt: githubIssuePrompt(nameWithOwner, head, issueRef.folder), planItem: { file: 'issues', itemText: issueKey(nameWithOwner, head.number) } }),
          },
        ]
      : [];
  const buttons = [...session, ...build, ...rename, ...closing];
  const save = (doing: string, params: Record<string, unknown>) => {
    change({ title: doing, params }).catch(() => {});
  };

  return (
    <>
      <IssuePageView
        side={head && <GithubIssueSide issueRef={issueRef} head={head} onChange={save} />}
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
      {onItem.sheet}
      <TextPrompt
        visible={renaming}
        title="Edit title"
        initialValue={head?.title}
        autoCapitalize="sentences"
        onClose={() => setRenaming(false)}
        onSubmit={(text) => {
          if (head && text && text !== head.title) save('Saving the title', { kind: 'title', issueId: head.id, title: text });
        }}
      />
    </>
  );
}
