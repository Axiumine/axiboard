// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { ErrorText, Hint, PrimaryButton } from '@/components/form';
import { useGitInfo } from '@/git/info-query';
import { ON_COMPUTER } from '@/shell/words';
import { useCapability, useConnection } from '@/store/connection';
import { colors, spacing } from '@/theme';
import { ask } from '@/worktrees/queries';

/** Offered while the project's folder is not a Git repository of its own, as on the desktop: git init, with no commit. */
export function InitGit({ projectId }: { projectId: string }) {
  const supported = useCapability('init-project-folder-git');
  const online = useConnection((s) => s.status.state === 'online');
  const info = useGitInfo(supported ? projectId : undefined);
  const client = useQueryClient();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  if (!supported || info.data?.projectFolder?.git !== false) return null;
  const init = async () => {
    setBusy(true);
    setError('');
    const answer = await ask<{ ok?: boolean; error?: string }>('init-project-folder-git', [projectId]);
    setBusy(false);
    if (!answer.ok) {
      setError(answer.error || 'git init did not work.');
      return;
    }
    // The repositories, the graph and what each view reads of them.
    await client.invalidateQueries();
  };
  const onPress = () => {
    void init();
  };
  // On a computer it is a quiet line of the page: the history under it is what one came for.
  if (ON_COMPUTER)
    return (
      <View style={styles.line}>
        <Hint>The project folder is not a Git repository.</Hint>
        <Pressable onPress={onPress} disabled={!online || busy} accessibilityRole="button" accessibilityState={{ disabled: !online || busy, busy }}>
          <Text style={[styles.link, (!online || busy) && styles.off]}>{busy ? 'Initializing…' : 'Init Git in project folder'}</Text>
        </Pressable>
        <ErrorText>{error}</ErrorText>
      </View>
    );
  return (
    <View style={styles.box}>
      <Hint>The project folder is not a Git repository.</Hint>
      <PrimaryButton compact label="Init Git in project folder" busyLabel="Initializing…" busy={busy} disabled={!online} onPress={onPress} />
      <ErrorText>{error}</ErrorText>
    </View>
  );
}

const styles = StyleSheet.create({
  box: { paddingHorizontal: spacing.lg, paddingVertical: spacing.sm, gap: spacing.xs },
  line: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', columnGap: spacing.sm, paddingHorizontal: spacing.lg, paddingTop: spacing.sm },
  link: { color: colors.accent, fontSize: 13 },
  off: { opacity: 0.5 },
});
