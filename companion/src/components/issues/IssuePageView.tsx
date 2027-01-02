// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import Ionicons from '@expo/vector-icons/Ionicons';
import * as Clipboard from 'expo-clipboard';
import { Stack } from 'expo-router';
import type { ReactNode } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import { actionStyles as s, NoticeBar } from '@/components/actions/parts';
import { ChatMarkdown } from '@/components/chat/ChatMarkdown';
import { usePullRefresh } from '@/components/PullRefresh';
import { openInAppBrowser } from '@/components/pulls/PullRequestWebPage';
import type { IssueEntry, IssuePage } from '@/issues/model';
import type { Notice } from '@/issues/notices';
import { DESCRIPTION } from '@/issues/texts';
import { useAreaWidth } from '@/layout/size';
import { relativeTime } from '@/sessions/model';
import { useConnection } from '@/store/connection';
import { colors, spacing } from '@/theme';
import { IssueIcon, ShowMore, type Paged } from './IssueListView';
import { LabelPills, Loading } from './parts';
import type { TextTools } from './useIssueTexts';

export type IssueButton = { label: string; destructive?: boolean; onPress: () => void };

/**
 * An issue as its service's page shows it: its head (state, labels, assignees, milestone, due date), its description and
 * its comments and events, oldest first, with Comment and the changes of its state where the account may.
 */
export function IssuePageView({
  number,
  title,
  query,
  loaded,
  page,
  entries,
  notice,
  onCloseNotice,
  onReload,
  onComment,
  buttons,
  service,
  children,
  side,
  tools,
}: {
  number: number;
  title?: string;
  query: Paged;
  /** The first page came: without a head then, the issue could not be read. */
  loaded: boolean;
  page: IssuePage | undefined;
  entries: readonly IssueEntry[];
  notice: Notice | null;
  onCloseNotice: () => void;
  onReload: () => unknown;
  onComment?: () => void;
  buttons: readonly IssueButton[];
  /** Whose page "Open on …" opens. */
  service: 'GitHub' | 'GitLab';
  /** What the service adds under the description. */
  children?: ReactNode;
  /** The rows that change labels, assignees and milestone; with them the head does not repeat those. */
  side?: ReactNode;
  /** The reactions and the menu under each text, with the sheet they open. */
  tools?: TextTools;
}) {
  const online = useConnection((c) => c.status.state === 'online');
  const pull = usePullRefresh(() => (online ? onReload() : undefined));
  const width = useAreaWidth() - spacing.lg * 2;

  if (!loaded) {
    return (
      <View style={s.center}>
        <Stack.Screen options={{ title: title || `#${number}` }} />
        {query.error ? (
          <>
            <Text style={s.emptyTitle}>{service} did not answer</Text>
            <Text style={s.emptyText}>{query.error.message}</Text>
            <Pressable onPress={() => query.refetch()} accessibilityRole="button">
              <Text style={s.link}>Try again</Text>
            </Pressable>
          </>
        ) : (
          <Loading text="Reading the issue…" />
        )}
      </View>
    );
  }
  if (!page) {
    return (
      <View style={s.center}>
        <Stack.Screen options={{ title: `#${number}` }} />
        <Text style={s.emptyText}>The issue could not be read.</Text>
      </View>
    );
  }

  return (
    <View style={s.screen}>
      <Stack.Screen options={{ title: `#${page.number}` }} />
      <ScrollView refreshControl={pull} contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
        <View style={styles.head}>
          <IssueIcon open={page.open} size={22} />
          <View style={s.flex}>
            <Text style={styles.title}>
              {page.confidential ? '🔒 ' : ''}
              {page.title}
            </Text>
            <Text style={s.faint}>
              {page.byline} · {relativeTime(page.createdAt)}
              {page.marks}
            </Text>
            {side ? null : <LabelPills labels={page.labels} />}
            {side
              ? null
              : page.facts.map((fact) => (
                  <Text key={fact} style={s.faint}>
                    {fact}
                  </Text>
                ))}
          </View>
        </View>
        <View style={[s.buttons, styles.pad]}>
          {onComment ? (
            <Pressable onPress={onComment} disabled={!online} style={({ pressed }) => [s.button, s.primary, pressed && s.pressed]} accessibilityRole="button">
              <Ionicons name="chatbubble-outline" size={14} color={colors.accent} />
              <Text style={[s.buttonText, s.primaryText]}>Comment</Text>
            </Pressable>
          ) : null}
          {buttons.map((button) => (
            <Pressable key={button.label} onPress={button.onPress} disabled={!online} style={({ pressed }) => [s.button, button.destructive && s.danger, pressed && s.pressed]} accessibilityRole="button">
              <Text style={[s.buttonText, button.destructive && s.dangerText]}>{button.label}</Text>
            </Pressable>
          ))}
          <Pressable
            onPress={() => {
              Clipboard.setStringAsync(page.url).catch(() => {});
            }}
            style={({ pressed }) => [s.button, pressed && s.pressed]}
            accessibilityRole="button"
          >
            <Text style={s.buttonText}>Copy link</Text>
          </Pressable>
          {/^https:\/\//i.test(page.url) ? (
            <Pressable onPress={() => openInAppBrowser(page.url)} style={({ pressed }) => [s.button, pressed && s.pressed]} accessibilityRole="button">
              <Ionicons name="globe-outline" size={14} color={colors.textDim} />
              <Text style={s.buttonText}>Open on {service}</Text>
            </Pressable>
          ) : null}
        </View>
        {side ? <View style={styles.pad}>{side}</View> : null}
        {notice ? <NoticeBar notice={notice} onClose={onCloseNotice} /> : null}
        <View style={styles.pad}>
          {page.body.trim() ? <ChatMarkdown text={page.body} width={width} /> : <Text style={s.faint}>No description.</Text>}
          {tools?.under(DESCRIPTION)}
          {children}
          <Text style={[s.sectionTitle, styles.gap]}>Activity</Text>
          {entries.length ? entries.map((entry) => <Entry key={entry.key} entry={entry} width={width} tools={tools} />) : <Text style={s.faint}>No comments yet.</Text>}
          {query.hasNextPage ? <ShowMore query={query} /> : null}
        </View>
      </ScrollView>
      {tools?.sheet}
    </View>
  );
}

function Entry({ entry, width, tools }: { entry: IssueEntry; width: number; tools?: TextTools }) {
  if (entry.kind === 'event')
    return (
      <Text style={[s.faint, styles.event]}>
        {entry.text} · {relativeTime(entry.at)}
      </Text>
    );
  return (
    <View style={[s.card, styles.message]}>
      <Text style={s.faint}>
        {entry.byline} · {relativeTime(entry.at)}
        {entry.marks}
      </Text>
      <ChatMarkdown text={tools?.shownBody(entry.key) ?? entry.body} width={width - spacing.md * 2} />
      {tools ? tools.under(entry.key) : entry.reactions ? <Text style={s.faint}>{entry.reactions}</Text> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  content: { paddingBottom: 48 },
  pad: { marginHorizontal: spacing.lg, marginTop: spacing.md },
  gap: { marginTop: spacing.lg, marginBottom: spacing.sm },
  head: { flexDirection: 'row', alignItems: 'flex-start', gap: spacing.sm, paddingHorizontal: spacing.lg, paddingTop: spacing.lg },
  title: { color: colors.text, fontSize: 17, fontWeight: '700', lineHeight: 24 },
  message: { marginBottom: spacing.sm },
  event: { paddingVertical: 4 },
});
