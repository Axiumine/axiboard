// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { router } from 'expo-router';
import { StyleSheet, Text, View } from 'react-native';

import { bannerOf } from '@/factory/job-banner-model';
import { useJobStore } from '@/factory/job-store';
import { useFactoryState } from '@/factory/queries';
import { colors, spacing } from '@/theme';
import { FactoryButton } from './FactoryButton';
import { useJobWords } from './FactoryJobWords';

/** Opens the Factory tab of the project with the job on its own screen, from any screen over the project's page. */
function showJob(projectId: string, jobId: string): void {
  useJobStore.getState().show(projectId, jobId);
  router.dismissTo({ pathname: '/project/[id]', params: { id: projectId, tab: 'factory' } });
}

/**
 * A banner over an open pull request the factory made: who made it, a way into its job, and the two things a person does to a pull
 * request that is ready (send feedback for another build, or reject it). Nothing is drawn for any other pull request, or while the
 * factory is off.
 */
export function FactoryJobBanner({ projectId, repoPath, pr }: { projectId: string; repoPath: string; pr: { number: number; url?: string } }) {
  const banner = bannerOf(useFactoryState(projectId).data, repoPath, pr);
  const { ask, busy, element } = useJobWords(projectId, 'banner');
  if (banner === null) return null;
  return (
    <View style={styles.box} accessibilityRole="summary">
      <Text style={styles.text}>{banner.text}</Text>
      <View style={styles.actions}>
        {banner.buttons.map((button) => (
          <FactoryButton
            key={button.key}
            label={button.label}
            disabled={busy && button.mode !== null}
            danger={button.key === 'reject'}
            onPress={() => (button.mode ? ask(banner.job, button.mode) : showJob(projectId, banner.job.id))}
          />
        ))}
      </View>
      {element}
    </View>
  );
}

const styles = StyleSheet.create({
  box: { padding: spacing.md, gap: spacing.sm, backgroundColor: colors.raised, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.border },
  text: { color: colors.text, fontSize: 14 },
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
});
