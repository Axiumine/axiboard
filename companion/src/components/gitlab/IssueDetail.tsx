// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { useMemo } from 'react';
import { Alert, Pressable, StyleSheet, Text, View } from 'react-native';

import { IssuePageView, type IssueButton } from '@/components/issues/IssuePageView';
import { gitlabEntry, gitlabPage, ISSUE_ACTION_COPY, issueAction, noticeOf, type GitlabRef } from '@/gitlab/model';
import { editIssue, reloadGitlab, setGitlabNotice, useGitlabNotice, useIssue } from '@/gitlab/queries';
import { spacing } from '@/theme';
import { openGitlabPage, openWrite, s } from './parts';

/** An issue of GitLab: its page, with Comment and Close or Reopen where the account may. Each change asks first. */
export function IssueDetail({ gitlabRef, number, title }: { gitlabRef: GitlabRef; number: number; title?: string }) {
  const query = useIssue(gitlabRef, number);
  const notice = useGitlabNotice(gitlabRef.projectId);
  const pages = query.data?.pages;
  const head = useMemo(() => pages?.flatMap((page) => ('issue' in page && page.issue ? [page.issue] : []))[0], [pages]);
  const entries = useMemo(() => (pages ?? []).flatMap((page) => ('timeline' in page ? page.timeline.items : [])).map(gitlabEntry), [pages]);

  const action = head ? issueAction(head) : null;
  const buttons: IssueButton[] = [];
  if (head && action) {
    const copy = ISSUE_ACTION_COPY[action];
    const change = async () => {
      setGitlabNotice(gitlabRef.projectId, { kind: 'busy', text: `${copy.title}…` });
      const answer = await editIssue(gitlabRef, { kind: action, number: head.number });
      setGitlabNotice(gitlabRef.projectId, noticeOf(answer, 'Done.', 'GitLab did not do it.'));
    };
    buttons.push({
      label: copy.confirm,
      destructive: copy.destructive,
      onPress: () => Alert.alert(copy.title, `#${head.number} ${head.title}\n\n${copy.text}`, [
        { text: 'Cancel', style: 'cancel' },
        { text: copy.confirm, style: copy.destructive ? 'destructive' : 'default', onPress: change },
      ]),
    });
  }

  return (
    <IssuePageView
      number={number}
      title={title}
      query={query}
      loaded={!!pages}
      page={head && gitlabPage(head)}
      entries={entries}
      notice={notice}
      onCloseNotice={() => setGitlabNotice(gitlabRef.projectId, null)}
      onReload={() => reloadGitlab(gitlabRef)}
      onComment={head?.can.comment ? () => openWrite(gitlabRef, 'issue', head.number) : undefined}
      buttons={buttons}
      service="GitLab"
    >
      {head?.relatedMergeRequests.length ? (
        <View style={styles.related}>
          <Text style={s.sectionTitle}>Merge requests</Text>
          {head.relatedMergeRequests.map((mr) => (
            <Pressable key={mr.number} onPress={() => openGitlabPage(mr.url)} accessibilityRole="link"><Text style={s.link} numberOfLines={1}>!{mr.number} {mr.title} ({mr.state})</Text></Pressable>
          ))}
        </View>
      ) : null}
    </IssuePageView>
  );
}

const styles = StyleSheet.create({
  related: { marginTop: spacing.lg, marginBottom: spacing.sm },
});
