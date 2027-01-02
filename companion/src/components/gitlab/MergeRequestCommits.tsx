// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { Pressable, StyleSheet, Text, View } from 'react-native';

import type { MrCommit } from '@/gitlab/model';
import { relativeTime } from '@/sessions/model';
import { spacing } from '@/theme';
import { Loading, openGitlabPage, s } from './parts';

type Props = { commits: { commits: MrCommit[]; truncated: boolean } | null; loading: boolean; failure: string | undefined; /** The page with all of them. */ url: string };

/** The commits of a merge request, in GitLab's order: each with who wrote it and when. A tap opens it on GitLab. */
export function MergeRequestCommits({ commits, loading, failure, url }: Props) {
  if (loading || (!commits && !failure)) return <Loading text="Reading the commits…" />;
  if (!commits) return <Text style={[s.faint, styles.pad]}>{failure}</Text>;
  if (!commits.commits.length) return <Text style={[s.faint, styles.pad]}>No commits.</Text>;
  return (
    <View>
      {commits.commits.map((commit) => (
        <Pressable key={commit.sha} onPress={() => openGitlabPage(commit.url)} disabled={!commit.url} style={({ pressed }) => [s.rowLine, pressed && s.pressed]} accessibilityRole={commit.url ? 'link' : undefined} accessibilityHint={commit.url ? 'Open the commit on GitLab' : undefined}>
          <View style={s.flex}>
            <Text style={s.text}>{commit.title}</Text>
            <Text style={s.faint}>
              {commit.authorName} · {relativeTime(commit.authoredAt)}
            </Text>
          </View>
          <Text style={s.mono}>{commit.shortId}</Text>
        </Pressable>
      ))}
      {commits.truncated ? (
        <Pressable onPress={() => openGitlabPage(`${url}/commits`)} style={styles.pad} accessibilityRole="link">
          <Text style={s.link}>The rest is on GitLab</Text>
        </Pressable>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  pad: { marginHorizontal: spacing.lg, marginTop: spacing.md },
});
