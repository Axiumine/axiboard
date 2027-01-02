// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import Ionicons from '@expo/vector-icons/Ionicons';
import { useQuery } from '@tanstack/react-query';
import { Pressable, StyleSheet } from 'react-native';

import { openInAppBrowser } from '@/components/pulls/PullRequestWebPage';
import { request, useCapability, useConnection } from '@/store/connection';
import { colors } from '@/theme';

/** A remote that was added or changed meanwhile is seen once the page is this old, as on the desktop. */
const PAGE_AGE_MS = 30_000;

/** The page of a folder's repository on its host; null without one, and until it is known. */
function useRepoPage(path: string): string | null {
  const online = useConnection((s) => s.status.state === 'online');
  const supported = useCapability('get-folder-repo-url');
  const { data } = useQuery({ queryKey: ['repo-page', path], queryFn: () => request('get-folder-repo-url', [path]), enabled: online && supported, staleTime: PAGE_AGE_MS });
  const url = data?.url;
  return url && /^https?:\/\//i.test(url) ? url : null;
}

/** Opens the page of a folder's repository (on GitHub, GitLab…) in the browser; nothing for a folder that has none. */
export function RepoPageButton({ path, name }: { path: string; name: string }) {
  const url = useRepoPage(path);
  if (!url) return null;
  return (
    <Pressable onPress={() => openInAppBrowser(url)} hitSlop={8} style={({ pressed }) => pressed && styles.pressed} accessibilityRole="link" accessibilityLabel={`Open the page of ${name} in the browser`}>
      <Ionicons name="globe-outline" size={15} color={colors.textDim} />
    </Pressable>
  );
}

const styles = StyleSheet.create({ pressed: { opacity: 0.6 } });
