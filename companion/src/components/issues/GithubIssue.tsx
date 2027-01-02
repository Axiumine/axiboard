// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { router } from 'expo-router';
import { useMemo, useState } from 'react';
import { Alert } from 'react-native';

import { refParams } from '@/components/gitlab/parts';
import { BUILD_LABEL, buildRequest, issueBuildKey } from '@/factory/mark-model';
import { useFactoryMarks } from '@/factory/mark-queries';
import { useFactorySend } from '@/factory/queries';
import { githubChanges, githubEntry, githubPage, LOCK_REASONS, mayComment, type GithubIssueHead, type IssueChange, type RepoRef } from '@/issues/model';
import { editGithubIssue, reloadGithubIssues, setIssuesNotice, useGithubIssue, useIssuesNotice } from '@/issues/queries';
import { GITHUB_CHANGES, githubTexts } from '@/issues/texts';
import { useGoneRow } from '@/overview/gone-rows';
import { setPullDraft } from '@/pulls/queries';
import { TextPrompt } from '@/components/TextPrompt';
import { GithubIssueSide } from './GithubIssueSide';
import { IssuePageView } from './IssuePageView';
import { useIssueAdmin, type AdminChoice } from './useIssueAdmin';
import { useIssueTexts } from './useIssueTexts';
import { useStartOnItem } from '@/components/project/useStartOnItem';
import { githubIssuePrompt, issueKey } from '@axiboard/shared/forge-prompts';

/** What only those who may write to the repository do to an issue: lock its conversation, saying why, and pin it. */
function adminChoices(head: GithubIssueHead | undefined): AdminChoice[] {
  if (!head?.can.write) return [];
  const issueId = head.id;
  const reasons = LOCK_REASONS.map(([reason, label]) => ({ label, doing: 'Locking the conversation', params: { kind: 'lock', issueId, ...(reason && { reason }) } }));
  return [
    head.locked ? { label: 'Unlock conversation', doing: 'Unlocking the conversation', params: { kind: 'unlock', issueId } } : { label: 'Lock conversation', title: 'Lock conversation', choices: reasons },
    head.pinned ? { label: 'Unpin issue', doing: 'Unpinning the issue', params: { kind: 'unpin', issueId } } : { label: 'Pin issue', doing: 'Pinning the issue', params: { kind: 'pin', issueId } },
  ];
}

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
  const [isDeleted, setDeleted] = useState(false);
  useGoneRow(issueRef.projectId, { kind: 'issue', repoPath: issueRef.folder, id: number }, isDeleted || query.isLoadingError || (!!head && head.state !== 'OPEN'));
  const items = useMemo(() => (pages ?? []).flatMap((page) => page.timeline?.items ?? []), [pages]);
  const entries = useMemo(() => items.map(githubEntry), [items]);
  const texts = useMemo(() => (head ? githubTexts(head, items) : []), [head, items]);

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
  const save = (doing: string, params: Record<string, unknown>) => {
    change({ title: doing, params }).catch(() => {});
  };
  /** The screen where a text is written: a comment, or (`edit`) the description or a comment that is there. */
  const write = (more: Record<string, string>) => router.push({ pathname: '/issues/write', params: { ...refParams(issueRef), issueId: head?.id ?? '', ...more } });
  const tools = useIssueTexts({
    texts,
    changes: GITHUB_CHANGES,
    onChange: (doing, params) => {
      if (doing) save(doing, params);
      else react(params).catch(() => {});
    },
    onEdit: (text) => {
      const draftKey = `issue-edit:${text.id}`;
      setPullDraft(draftKey, text.body);
      write({ edit: text.id, draftKey });
    },
  });
  /** A reaction says nothing when it is taken. */
  const react = async (params: Record<string, unknown>) => {
    const answer = await editGithubIssue(issueRef, params);
    if (!answer.ok) setIssuesNotice(issueRef.projectId, { kind: 'error', text: answer.error || 'GitHub did not take the reaction.' });
  };
  const remove = async () => {
    setIssuesNotice(issueRef.projectId, { kind: 'busy', text: 'Deleting the issue…' });
    const answer = await editGithubIssue(issueRef, { kind: 'delete', issueId: head?.id, confirmed: true });
    setIssuesNotice(issueRef.projectId, answer.ok ? { kind: 'ok', text: answer.message || 'Issue deleted.' } : { kind: 'error', text: answer.error || 'GitHub did not delete it.' });
    if (!answer.ok) return;
    setDeleted(true);
    router.back();
  };
  const admin = useIssueAdmin({
    service: 'GitHub',
    number,
    choices: adminChoices(head),
    onChange: save,
    onDelete: head?.can.delete
      ? () => {
          remove().catch(() => {});
        }
      : undefined,
  });
  const buttons = [...session, ...build, ...rename, ...closing, ...admin.buttons];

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
        onComment={head && mayComment(head) ? () => write({ draftKey: `issue-comment:${head.id}`, close: head.state === 'OPEN' && head.can.close ? '1' : '', reopen: head.state === 'CLOSED' && head.can.reopen ? '1' : '' }) : undefined}
        buttons={buttons}
        service="GitHub"
        tools={tools}
      />
      {admin.sheet}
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
