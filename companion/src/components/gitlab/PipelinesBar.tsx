// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import Ionicons from '@expo/vector-icons/Ionicons';
import { Pressable, Text, View } from 'react-native';

import type { GitlabRef } from '@/gitlab/model';
import { useCapability, useConnection } from '@/store/connection';
import { colors, spacing } from '@/theme';
import { openRunPipeline, openSchedules, s } from './parts';

/** Over the pipelines: Run pipeline and the schedules, each when the computer offers it. */
export function PipelinesBar({ gitlabRef }: { gitlabRef: GitlabRef }) {
  const online = useConnection((c) => c.status.state === 'online');
  const run = useCapability('get-gitlab-run-form');
  const manage = useCapability('get-gitlab-pipelines-manage');
  if (!run && !manage) return null;
  return (
    <View style={[s.buttons, { paddingHorizontal: spacing.lg, paddingVertical: spacing.sm }]}>
      {run ? (
        <Pressable onPress={() => openRunPipeline(gitlabRef)} disabled={!online} style={({ pressed }) => [s.button, s.primary, pressed && s.pressed]} accessibilityRole="button">
          <Ionicons name="play" size={14} color={colors.accent} /><Text style={[s.buttonText, s.primaryText]}>Run pipeline</Text>
        </Pressable>
      ) : null}
      {manage ? (
        <Pressable onPress={() => openSchedules(gitlabRef)} style={({ pressed }) => [s.button, pressed && s.pressed]} accessibilityRole="button">
          <Ionicons name="time-outline" size={14} color={colors.textDim} /><Text style={s.buttonText}>Schedules</Text>
        </Pressable>
      ) : null}
    </View>
  );
}
