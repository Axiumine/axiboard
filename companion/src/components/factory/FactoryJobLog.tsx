// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { useRef } from 'react';
import { ScrollView, StyleSheet, Text, type ScrollViewInstance } from 'react-native';

import { mono } from '@/components/git/diff-style';
import { useLiveLog } from '@/factory/work-queries';
import { colors, spacing } from '@/theme';
import type { FactoryJobDto } from '@axiboard/shared/remote/dto-factory';
import { Section } from '../project/Section';

/**
 * The live log of the stage a job runs now: the end of its log, read again every 3 seconds while the stage runs and the job is in
 * front. It sticks to its end: each new text shows its last line. Nothing for a job that runs no stage.
 */
export function FactoryJobLog({ projectId, job, watching }: { projectId: string; job: FactoryJobDto; watching: boolean }) {
  const text = useLiveLog(projectId, job, watching);
  const scroll = useRef<ScrollViewInstance>(null);
  if (!job.active) return null;
  return (
    <Section title="Live log">
      <ScrollView ref={scroll} style={styles.box} nestedScrollEnabled onContentSizeChange={() => scroll.current?.scrollToEnd({ animated: false })}>
        <Text style={styles.text} selectable>
          {text}
        </Text>
      </ScrollView>
    </Section>
  );
}

const styles = StyleSheet.create({
  box: { maxHeight: 260, borderRadius: 6, backgroundColor: colors.surface, padding: spacing.sm },
  text: { color: colors.textDim, fontSize: 12, lineHeight: 15, fontFamily: mono },
});
