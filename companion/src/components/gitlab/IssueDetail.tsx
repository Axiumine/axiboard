// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { useMemo, useState } from 'react';
import { router } from 'expo-router';
import { Alert, Pressable, StyleSheet, Text, View } from 'react-native';

import { IssuePageView, type IssueButton } from '@/components/issues/IssuePageView';
import { useIssueAdmin } from '@/components/issues/useIssueAdmin';
import { useIssueTexts } from '@/components/issues/useIssueTexts';
import { gitlabEntry, gitlabPage, ISSUE_ACTION_COPY, issueAction, noticeOf, type GitlabRef } from '@/gitlab/model';
import { editIssue, reloadGitlab, setGitlabNotice, useGitlabNotice, useIssue } from '@/gitlab/queries';
import { gitlabChanges, gitlabTexts, isDescription } from '@/issues/texts';
import { useGoneRow } from '@/overview/gone-rows';
import { setPullDraft } from '@/pulls/queries';
import { TextPrompt } from '@/components/TextPrompt';
import { spacing } from '@/theme';
import { IssueSide } from './IssueSide';
import { useStartOnItem } from '@/components/project/useStartOnItem';
import { gitlabIssuePrompt, issueKey } from '@axiboard/shared/forge-prompts';
import { openGitlabPage, openWrite, s } from './parts';

/** An issue of GitLab: its page, with Comment and Close or Reopen where the account may. Each change asks first. */
export function IssueDetail({ gitlabRef, number, title }: { gitlabRef: GitlabRef; number: number; title?: string }) {
  const query = useIssue(gitlabRef, number);
  const notice = useGitlabNotice(gitlabRef.projectId);
  const pages = query.data?.pages;
  const head = useMemo(() => pages?.flatMap((page) => ('issue' in page && page.issue ? [page.issue] : []))[0], [pages]);
  const [isDeleted, setDeleted] = useState(false);
  useGoneRow(gitlabRef.projectId, { kind: 'issue', repoPath: gitlabRef.folder, id: number }, isDeleted || query.isLoadingError || (!!head && head.state !== 'OPEN'));
  const items = useMemo(() => (pages ?? []).flatMap((page) => ('timeline' in page ? page.timeline.items : [])), [pages]);
  const entries = useMemo(() => items.map(gitlabEntry), [items]);
  const texts = useMemo(() => (head ? gitlabTexts(head, items) : []), [head, items]);

  const [renaming, setRenaming] = useState(false);
  const save = async (doing: string, params: Record<string, unknown>) => {
    setGitlabNotice(gitlabRef.projectId, { kind: 'busy', text: `${doing}…` });
    const answer = await editIssue(gitlabRef, params);
    setGitlabNotice(gitlabRef.projectId, noticeOf(answer, 'Done.', 'GitLab did not do it.'));
  };
  const change = (doing: string, params: Record<string, unknown>) => {
    save(doing, params).catch(() => {});
  };
  /** A reaction says nothing when it is taken. */
  const react = async (params: Record<string, unknown>) => {
    const answer = await editIssue(gitlabRef, params);
    if (!answer.ok) setGitlabNotice(gitlabRef.projectId, noticeOf(answer, '', 'GitLab did not take the reaction.'));
  };
  const tools = useIssueTexts({
    texts,
    changes: gitlabChanges(number),
    onChange: (doing, params) => {
      if (doing) change(doing, params);
      else react(params).catch(() => {});
    },
    onEdit: (text) => {
      const draftKey = `gitlab-issue-edit:${gitlabRef.folder}:${number}:${text.id}`;
      setPullDraft(draftKey, text.body);
      openWrite(gitlabRef, 'issue', number, { edit: isDescription(text) ? text.key : text.id, draftKey });
    },
  });
  const remove = async () => {
    setGitlabNotice(gitlabRef.projectId, { kind: 'busy', text: 'Deleting the issue…' });
    const answer = await editIssue(gitlabRef, { kind: 'delete', number, confirmed: true });
    setGitlabNotice(gitlabRef.projectId, noticeOf(answer, 'Issue deleted.', 'GitLab did not delete it.'));
    if (!answer.ok) return;
    setDeleted(true);
    router.back();
  };
  const admin = useIssueAdmin({
    service: 'GitLab',
    number,
    choices: head?.can.write ? [head.locked ? { label: 'Unlock discussion', doing: 'Unlocking the discussion', params: { kind: 'unlock', number } } : { label: 'Lock discussion', doing: 'Locking the discussion', params: { kind: 'lock', number } }] : [],
    onChange: change,
    onDelete: head?.can.delete
      ? () => {
          remove().catch(() => {});
        }
      : undefined,
  });
  const action = head ? issueAction(head) : null;
  const buttons: IssueButton[] = head?.can.update ? [{ label: 'Edit title', onPress: () => setRenaming(true) }] : [];
  const onItem = useStartOnItem(gitlabRef.projectId);
  const where = pages?.flatMap((page) => ('host' in page && page.host && page.nameWithOwner ? [{ host: page.host, path: page.nameWithOwner }] : []))[0];
  if (onItem.start && head && where)
    buttons.unshift({
      label: 'Start a session',
      onPress: () => onItem.start?.({ title: `#${head.number} ${head.title}`, prompt: gitlabIssuePrompt(where, head, gitlabRef.folder), planItem: { file: 'gitlab-issues', itemText: issueKey(where.path, head.number) } }),
    });
  if (head && action) {
    const copy = ISSUE_ACTION_COPY[action];
    const changeState = async () => {
      setGitlabNotice(gitlabRef.projectId, { kind: 'busy', text: `${copy.title}…` });
      const answer = await editIssue(gitlabRef, { kind: action, number: head.number });
      setGitlabNotice(gitlabRef.projectId, noticeOf(answer, 'Done.', 'GitLab did not do it.'));
    };
    buttons.push({
      label: copy.confirm,
      destructive: copy.destructive,
      onPress: () =>
        Alert.alert(copy.title, `#${head.number} ${head.title}\n\n${copy.text}`, [
          { text: 'Cancel', style: 'cancel' },
          { text: copy.confirm, style: copy.destructive ? 'destructive' : 'default', onPress: changeState },
        ]),
    });
  }

  return (
    <>
      <IssuePageView
        side={head && <IssueSide gitlabRef={gitlabRef} head={head} onChange={change} />}
        number={number}
        title={title}
        query={query}
        loaded={!!pages}
        page={head && gitlabPage(head)}
        entries={entries}
        notice={notice}
        onCloseNotice={() => setGitlabNotice(gitlabRef.projectId, null)}
        onReload={() => reloadGitlab(gitlabRef)}
        onComment={head?.can.comment ? () => openWrite(gitlabRef, 'issue', number, { draftKey: `gitlab-issue-comment:${gitlabRef.folder}:${number}`, close: action === 'close' ? '1' : '', reopen: action === 'reopen' ? '1' : '' }) : undefined}
        buttons={[...buttons, ...admin.buttons]}
        service="GitLab"
        tools={tools}
      >
        {head?.relatedMergeRequests.length ? (
          <View style={styles.related}>
            <Text style={s.sectionTitle}>Merge requests</Text>
            {head.relatedMergeRequests.map((mr) => (
              <Pressable key={mr.number} onPress={() => openGitlabPage(mr.url)} accessibilityRole="link">
                <Text style={s.link} numberOfLines={1}>
                  !{mr.number} {mr.title} ({mr.state})
                </Text>
              </Pressable>
            ))}
          </View>
        ) : null}
      </IssuePageView>
      {admin.sheet}
      {onItem.sheet}
      <TextPrompt
        visible={renaming}
        title="Edit title"
        initialValue={head?.title}
        autoCapitalize="sentences"
        onClose={() => setRenaming(false)}
        onSubmit={(text) => {
          if (head && text && text !== head.title) save('Saving the title', { kind: 'title', number: head.number, title: text }).catch(() => {});
        }}
      />
    </>
  );
}

const styles = StyleSheet.create({
  related: { marginTop: spacing.lg, marginBottom: spacing.sm },
});
