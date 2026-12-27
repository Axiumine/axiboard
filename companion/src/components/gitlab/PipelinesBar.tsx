// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import Ionicons from '@expo/vector-icons/Ionicons';
import { Pressable, Text, View } from 'react-native';

import type { GitlabRef } from '@/gitlab/model';
import { useCapability, useConnection } from '@/store/connection';
import { colors, spacing } from '@/theme';
import { openCiFile, openManage, openRunPipeline, openSchedules, s } from './parts';

/** Over the pipelines: Run pipeline, the Manage lists and the CI file, each when the computer offers it. */
export function PipelinesBar({ gitlabRef }: { gitlabRef: GitlabRef }) {
  const online = useConnection((c) => c.status.state === 'online');
  const run = useCapability('get-gitlab-run-form');
  const manage = useCapability('get-gitlab-pipelines-manage');
  const more = useCapability('get-gitlab-ci-file');
  if (!run && !manage && !more) return null;
  const link = (label: string, icon: keyof typeof Ionicons.glyphMap, onPress: () => void) => (
    <Pressable key={label} onPress={onPress} style={({ pressed }) => [s.button, pressed && s.pressed]} accessibilityRole="button">
      <Ionicons name={icon} size={14} color={colors.textDim} />
      <Text style={s.buttonText}>{label}</Text>
    </Pressable>
  );
  return (
    <View style={[s.buttons, { paddingHorizontal: spacing.lg, paddingVertical: spacing.sm }]}>
      {run ? (
        <Pressable onPress={() => openRunPipeline(gitlabRef)} disabled={!online} style={({ pressed }) => [s.button, s.primary, pressed && s.pressed]} accessibilityRole="button">
          <Ionicons name="play" size={14} color={colors.accent} />
          <Text style={[s.buttonText, s.primaryText]}>Run pipeline</Text>
        </Pressable>
      ) : null}
      {manage ? link('Schedules', 'time-outline', () => openSchedules(gitlabRef)) : null}
      {more ? (
        <>
          {link('Runners', 'hardware-chip-outline', () => openManage(gitlabRef, 'runners'))}
          {link('Environments', 'cloud-outline', () => openManage(gitlabRef, 'environments'))}
          {link('Deployments', 'rocket-outline', () => openManage(gitlabRef, 'deployments'))}
          {link('CI/CD file', 'document-text-outline', () => openCiFile(gitlabRef))}
        </>
      ) : null}
    </View>
  );
}
