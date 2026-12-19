// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import Ionicons from '@expo/vector-icons/Ionicons';
import * as Clipboard from 'expo-clipboard';
import { Stack } from 'expo-router';
import { useMemo } from 'react';
import { ActivityIndicator, Alert, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import { NoticeBar } from '@/components/actions/parts';
import { ChatMarkdown } from '@/components/chat/ChatMarkdown';
import { usePullRefresh } from '@/components/PullRefresh';
import { errorTitle, isMessage, noticeOf, ISSUE_ACTION_COPY, issueAction, issueEventLine, type GitlabRef, type IssueEvent, type IssueMessage } from '@/gitlab/model';
import { editIssue, reloadGitlab, setGitlabNotice, useGitlabNotice, useIssue } from '@/gitlab/queries';
import { useAreaWidth } from '@/layout/size';
import { relativeTime } from '@/sessions/model';
import { useConnection } from '@/store/connection';
import { colors, spacing } from '@/theme';
import { GitlabLink, LabelPills, Loading, openGitlabPage, openWrite, s } from './parts';

/**
 * An issue as GitLab's page shows it: its head (state, labels, assignees, milestone, due date), its description and its
 * notes, oldest first, with Comment and Close or Reopen where the account may. Each change asks first.
 */
export function IssueDetail({ gitlabRef, number, title }: { gitlabRef: GitlabRef; number: number; title?: string }) {
  const online = useConnection((c) => c.status.state === 'online');
  const query = useIssue(gitlabRef, number);
  const notice = useGitlabNotice(gitlabRef.projectId);
  const pull = usePullRefresh(() => (online ? reloadGitlab(gitlabRef) : undefined));
  const width = useAreaWidth() - spacing.lg * 2;
  const pages = query.data?.pages;
  const head = useMemo(() => pages?.flatMap((page) => ('issue' in page && page.issue ? [page.issue] : []))[0], [pages]);
  const items = useMemo(() => (pages ?? []).flatMap((page) => ('timeline' in page ? page.timeline.items : [])), [pages]);

  if (!pages) {
    return (
      <View style={s.center}>
        <Stack.Screen options={{ title: title || `#${number}` }} />
        {query.error ? <><Text style={s.emptyTitle}>{errorTitle(undefined)}</Text><Text style={s.emptyText}>{query.error.message}</Text><Pressable onPress={() => query.refetch()} accessibilityRole="button"><Text style={s.link}>Try again</Text></Pressable></> : <Loading text="Reading the issue…" />}
      </View>
    );
  }
  if (!head) {
    return <View style={s.center}><Stack.Screen options={{ title: `#${number}` }} /><Text style={s.emptyText}>The issue could not be read.</Text></View>;
  }

  const action = issueAction(head);
  const run = () => {
    if (!action) return;
    const copy = ISSUE_ACTION_COPY[action];
    Alert.alert(copy.title, `#${head.number} ${head.title}\n\n${copy.text}`, [
      { text: 'Cancel', style: 'cancel' },
      {
        text: copy.confirm,
        style: copy.destructive ? 'destructive' : 'default',
        onPress: async () => {
          setGitlabNotice(gitlabRef.projectId, { kind: 'busy', text: `${copy.title}…` });
          const answer = await editIssue(gitlabRef, { kind: action, number: head.number });
          setGitlabNotice(gitlabRef.projectId, noticeOf(answer, 'Done.', 'GitLab did not do it.'));
        },
      },
    ]);
  };
  const open = head.state === 'OPEN';

  return (
    <View style={s.screen}>
      <Stack.Screen options={{ title: `#${head.number}` }} />
      <ScrollView refreshControl={pull} contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
        <View style={styles.head}>
          <Ionicons name={open ? 'radio-button-on' : 'checkmark-circle'} size={22} color={open ? colors.running : '#b48cf0'} accessibilityLabel={open ? 'Open' : 'Closed'} />
          <View style={s.flex}>
            <Text style={styles.title}>{head.confidential ? '🔒 ' : ''}{head.title}</Text>
            <Text style={s.faint}>{head.reference || `#${head.number}`} · {head.message.author} · {relativeTime(head.createdAt)}{head.locked ? ' · locked' : ''}</Text>
            <LabelPills labels={head.labels} />
            {head.assignees.length ? <Text style={s.faint}>Assigned to {head.assignees.map((person) => person.login).join(', ')}</Text> : null}
            {head.milestone ? <Text style={s.faint}>Milestone: {head.milestone.title}</Text> : null}
            {head.dueDate ? <Text style={s.faint}>Due {head.dueDate}</Text> : null}
          </View>
        </View>
        <View style={[s.buttons, styles.pad]}>
          {head.can.comment ? (
            <Pressable onPress={() => openWrite(gitlabRef, 'issue', head.number)} disabled={!online} style={({ pressed }) => [s.button, s.primary, pressed && s.pressed]} accessibilityRole="button">
              <Ionicons name="chatbubble-outline" size={14} color={colors.accent} /><Text style={[s.buttonText, s.primaryText]}>Comment</Text>
            </Pressable>
          ) : null}
          {action ? (
            <Pressable onPress={run} disabled={!online} style={({ pressed }) => [s.button, action === 'close' && s.danger, pressed && s.pressed]} accessibilityRole="button">
              <Text style={[s.buttonText, action === 'close' && s.dangerText]}>{ISSUE_ACTION_COPY[action].confirm}</Text>
            </Pressable>
          ) : null}
          <Pressable onPress={() => { Clipboard.setStringAsync(head.url).catch(() => {}); }} style={({ pressed }) => [s.button, pressed && s.pressed]} accessibilityRole="button"><Text style={s.buttonText}>Copy link</Text></Pressable>
          <GitlabLink url={head.url} />
        </View>
        {notice ? <NoticeBar notice={notice} onClose={() => setGitlabNotice(gitlabRef.projectId, null)} /> : null}
        <View style={styles.pad}>
          {head.message.body.trim() ? <ChatMarkdown text={head.message.body} width={width} /> : <Text style={s.faint}>No description.</Text>}
          {head.relatedMergeRequests.length ? (
            <View style={styles.gap}>
              <Text style={s.sectionTitle}>Merge requests</Text>
              {head.relatedMergeRequests.map((mr) => (
                <Pressable key={mr.number} onPress={() => openGitlabPage(mr.url)} accessibilityRole="link"><Text style={s.link} numberOfLines={1}>!{mr.number} {mr.title} ({mr.state})</Text></Pressable>
              ))}
            </View>
          ) : null}
          <Text style={[s.sectionTitle, styles.gap]}>Activity</Text>
          {items.length ? items.map((item, at) => (isMessage(item) ? <Message key={`m${item.id}`} message={item} width={width} /> : <Event key={`e${at}`} event={item} />)) : <Text style={s.faint}>No comments yet.</Text>}
          {query.hasNextPage ? (
            <Pressable onPress={() => query.fetchNextPage()} style={styles.more} accessibilityRole="button">
              {query.isFetchingNextPage ? <ActivityIndicator color={colors.accent} /> : <Text style={s.link}>Show more</Text>}
            </Pressable>
          ) : null}
        </View>
      </ScrollView>
    </View>
  );
}

function Message({ message, width }: { message: IssueMessage; width: number }) {
  return (
    <View style={[s.card, styles.message]}>
      <Text style={s.faint}>{message.authorName || message.author} · {relativeTime(message.createdAt)}{message.editedAt ? ' · edited' : ''}{message.internal ? ' · internal' : ''}</Text>
      <ChatMarkdown text={message.body} width={width - spacing.md * 2} />
      {message.reactions.length ? <Text style={s.faint}>{message.reactions.map((reaction) => `:${reaction.name}: ${reaction.count}`).join('  ')}</Text> : null}
    </View>
  );
}

function Event({ event }: { event: IssueEvent }) {
  return <Text style={[s.faint, styles.event]}>{issueEventLine(event)} · {relativeTime(event.createdAt)}</Text>;
}

const styles = StyleSheet.create({
  content: { paddingBottom: 48 },
  pad: { marginHorizontal: spacing.lg, marginTop: spacing.md },
  gap: { marginTop: spacing.lg, marginBottom: spacing.sm },
  head: { flexDirection: 'row', alignItems: 'flex-start', gap: spacing.sm, paddingHorizontal: spacing.lg, paddingTop: spacing.lg },
  title: { color: colors.text, fontSize: 18, fontWeight: '700', lineHeight: 24 },
  message: { marginBottom: spacing.sm },
  event: { paddingVertical: 4 },
  more: { alignItems: 'center', paddingVertical: spacing.lg },
});
