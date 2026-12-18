// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import Ionicons from '@expo/vector-icons/Ionicons';
import { router } from 'expo-router';
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';

import { actionStyles } from '@/components/actions/parts';
import { openInAppBrowser } from '@/components/pulls/PullRequestWebPage';
import { bucketOf, labelColor, statusWords, webAddress, type Badge, type Bucket, type GitlabRef, type MrKind, type MrLabel, type Tone } from '@/gitlab/model';
import { colors, spacing } from '@/theme';

export { actionStyles as s };

const BUCKET_ICONS: Record<Bucket, { name: keyof typeof Ionicons.glyphMap; color: string }> = {
  success: { name: 'checkmark-circle', color: colors.running },
  failed: { name: 'close-circle', color: colors.danger },
  running: { name: 'sync-circle', color: colors.accent },
  pending: { name: 'time-outline', color: colors.attention },
  canceled: { name: 'stop-circle-outline', color: colors.textFaint },
  skipped: { name: 'remove-circle-outline', color: colors.textFaint },
  manual: { name: 'play-circle-outline', color: colors.textDim },
};

/** A pipeline's or a job's state as an icon, with its words for a screen reader. */
export function StatusIcon({ status, size = 16 }: { status: string; size?: number }) {
  const icon = BUCKET_ICONS[bucketOf(status)];
  return <Ionicons name={icon.name} size={size} color={icon.color} accessibilityLabel={statusWords(status)} />;
}

const MR_ICONS: Record<MrKind, { name: keyof typeof Ionicons.glyphMap; color: string; label: string }> = {
  open: { name: 'git-pull-request', color: colors.running, label: 'Open' },
  draft: { name: 'git-pull-request-outline', color: colors.textDim, label: 'Draft' },
  closed: { name: 'close-circle-outline', color: colors.danger, label: 'Closed' },
  merged: { name: 'git-merge', color: '#b48cf0', label: 'Merged' },
};

export function MrIcon({ kind, size = 18 }: { kind: MrKind; size?: number }) {
  const icon = MR_ICONS[kind];
  return <Ionicons name={icon.name} size={size} color={icon.color} accessibilityLabel={icon.label} />;
}

const TONES: Record<Tone, { color: string; background: string }> = {
  muted: { color: colors.textDim, background: 'rgba(255,255,255,0.07)' },
  bad: { color: colors.danger, background: 'rgba(224,108,117,0.14)' },
  good: { color: colors.running, background: 'rgba(76,175,143,0.14)' },
  warn: { color: colors.attention, background: 'rgba(224,160,80,0.14)' },
};

export function Pills({ badges }: { badges: readonly Badge[] }) {
  if (!badges.length) return null;
  return (
    <View style={styles.pills}>
      {badges.map((badge) => (
        <View key={badge.text} style={[styles.pill, { backgroundColor: TONES[badge.tone].background }]}>
          <Text style={[styles.pillText, { color: TONES[badge.tone].color }]}>{badge.text}</Text>
        </View>
      ))}
    </View>
  );
}

/** A project's labels: the name on GitLab's colour, or on the surface when it sent none. */
export function LabelPills({ labels }: { labels: readonly (MrLabel | { name: string; color: string })[] }) {
  if (!labels.length) return null;
  return (
    <View style={styles.pills}>
      {labels.map((label) => {
        const tint = labelColor(label.color);
        return (
          <View key={label.name} style={[styles.pill, { backgroundColor: tint ? `${tint}33` : 'rgba(255,255,255,0.07)', borderColor: tint ?? 'transparent', borderWidth: tint ? StyleSheet.hairlineWidth : 0 }]}>
            <Text style={[styles.pillText, { color: colors.text }]} numberOfLines={1}>{label.name}</Text>
          </View>
        );
      })}
    </View>
  );
}

/** GitLab's own page, inside the app. */
export function openGitlabPage(url: string | null | undefined) {
  const address = webAddress(url);
  if (address) openInAppBrowser(address);
}

export function GitlabLink({ url, label = 'Open in GitLab' }: { url: string | null | undefined; label?: string }) {
  if (!webAddress(url)) return null;
  return (
    <Pressable onPress={() => openGitlabPage(url)} style={({ pressed }) => [s.button, pressed && s.pressed]} accessibilityRole="button">
      <Ionicons name="globe-outline" size={14} color={colors.textDim} /><Text style={s.buttonText}>{label}</Text>
    </Pressable>
  );
}

/** The params every GitLab screen takes: where it reads. */
export function refParams(ref: GitlabRef): Record<string, string> {
  return { projectId: ref.projectId, folder: ref.folder, remote: ref.remote ?? '' };
}

export function refFrom(params: { projectId?: string; folder?: string; remote?: string }): GitlabRef | null {
  if (!params.projectId || !params.folder) return null;
  return { projectId: params.projectId, folder: params.folder, remote: params.remote || undefined };
}

export function openMergeRequest(ref: GitlabRef, iid: number, title = '') {
  router.push({ pathname: '/gitlab/mr/[iid]', params: { iid: String(iid), ...refParams(ref), title } });
}

export function openIssue(ref: GitlabRef, number: number, title = '') {
  router.push({ pathname: '/gitlab/issue/[number]', params: { number: String(number), ...refParams(ref), title } });
}

export function openPipeline(ref: GitlabRef, id: number, title = '') {
  router.push({ pathname: '/gitlab/pipeline/[id]', params: { id: String(id), ...refParams(ref), title } });
}

export function openJob(ref: GitlabRef, id: number, title = '') {
  router.push({ pathname: '/gitlab/job/[id]', params: { id: String(id), ...refParams(ref), title } });
}

/** Writing on a merge request or an issue (app/gitlab/write.tsx): a comment, or a reply to a thread. */
export function openWrite(ref: GitlabRef, target: 'mr' | 'issue', number: number, thread?: string) {
  router.push({ pathname: '/gitlab/write', params: { ...refParams(ref), target, number: String(number), thread: thread ?? '' } });
}

export function Loading({ text }: { text: string }) {
  return <View style={s.loading}><ActivityIndicator color={colors.accent} /><Text style={s.emptyText}>{text}</Text></View>;
}

export function Problem({ title, text, onRetry }: { title: string; text: string; onRetry?: () => void }) {
  return (
    <View style={s.center}>
      <Text style={s.emptyTitle}>{title}</Text>
      <Text style={s.emptyText}>{text}</Text>
      {onRetry ? <Pressable onPress={onRetry} accessibilityRole="button"><Text style={s.link}>Try again</Text></Pressable> : null}
    </View>
  );
}

export const partStyles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'flex-start', gap: spacing.sm, paddingHorizontal: spacing.lg, paddingVertical: spacing.md, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.border },
  title: { color: colors.text, fontSize: 15, fontWeight: '600', lineHeight: 20 },
  meta: { color: colors.textFaint, fontSize: 12, marginTop: 3 },
  flex: { flex: 1, minWidth: 0 },
  more: { alignItems: 'center', paddingVertical: spacing.lg },
});

const s = actionStyles;

const styles = StyleSheet.create({
  pills: { flexDirection: 'row', flexWrap: 'wrap', gap: 5, marginTop: 4 },
  pill: { borderRadius: 999, paddingHorizontal: 8, paddingVertical: 2, maxWidth: 220 },
  pillText: { fontSize: 11.5, fontWeight: '600' },
});
