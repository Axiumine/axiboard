// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { deleteArtifactsAsk, type JobRow } from '@/gitlab/model';
import { relativeTime } from '@/sessions/model';
import { spacing } from '@/theme';
import { formatBytes } from '@axiboard/shared/actions-model';
import { askToDelete } from './ask-delete';
import { s } from './parts';

/** The files a job left, until when they are kept, and the button that deletes them, which asks first. Nothing where it left none. */
export function JobArtifacts({ job, disabled, onDelete }: { job: JobRow; disabled: boolean; onDelete: () => void }) {
  if (!job.artifacts.length && !job.hasArchive) return null;
  return (
    <View style={styles.box}>
      <View style={styles.head}>
        <Text style={[s.sectionTitle, s.flex]}>Artifacts</Text>
        <Pressable onPress={() => askToDelete(deleteArtifactsAsk(job), onDelete)} disabled={disabled} style={({ pressed }) => [s.button, s.danger, pressed && s.pressed]} accessibilityRole="button" accessibilityLabel="Delete the artifacts">
          <Text style={[s.buttonText, s.dangerText]}>Delete</Text>
        </Pressable>
      </View>
      {job.artifactsExpireAt ? <Text style={s.faint}>Expire {relativeTime(job.artifactsExpireAt)}</Text> : null}
      {job.artifacts.map((file) => (
        <Text key={`${file.fileType}/${file.filename}`} style={s.faint}>
          {[file.filename, file.fileType, file.size === null ? '' : formatBytes(file.size)].filter(Boolean).join(' · ')}
        </Text>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  box: { marginHorizontal: spacing.lg, marginTop: spacing.lg, gap: spacing.xs },
  head: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
});
