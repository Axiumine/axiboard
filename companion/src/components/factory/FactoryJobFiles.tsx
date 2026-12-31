// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import { ChatMarkdown } from '@/components/chat/ChatMarkdown';
import { mono } from '@/components/git/diff-style';
import { fileView, namesView } from '@/factory/job-model';
import { useJobFile } from '@/factory/work-queries';
import { useAreaWidth } from '@/layout/size';
import { colors, spacing } from '@/theme';
import type { FactoryJobDto } from '@axiboard/shared/remote/dto-factory';
import { Section } from '../project/Section';

/** One file of a job: its text (Markdown for a `.md` file, monospace for the others), with a note when the computer sent only the start of it. */
function FileText({ projectId, job, name }: { projectId: string; job: FactoryJobDto; name: string }) {
  const view = fileView(name, useJobFile(projectId, job.id, name, job.updatedAt));
  const width = useAreaWidth() - spacing.lg * 2;
  if (view.kind === 'note') return <Text style={[styles.note, view.error && styles.error]}>{view.text}</Text>;
  return (
    <View style={styles.file}>
      {view.markdown ? (
        <ChatMarkdown text={view.text} width={width} />
      ) : (
        <ScrollView horizontal nestedScrollEnabled>
          <Text style={styles.mono} selectable>
            {view.text}
          </Text>
        </ScrollView>
      )}
      {view.cut === null ? null : <Text style={styles.note}>{view.cut}</Text>}
    </View>
  );
}

/** The files a job's stages wrote (the spec, the reviews, the gate's log, the patch): their names, and the text of the one the user taps. */
export function FactoryJobFiles({ projectId, job }: { projectId: string; job: FactoryJobDto }) {
  const [selected, setSelected] = useState<string | null>(null);
  const list = namesView(useJobFile(projectId, job.id, '', job.updatedAt));
  return (
    <Section title="Files">
      {list.kind === 'note' ? (
        <Text style={[styles.note, list.error && styles.error]}>{list.text}</Text>
      ) : (
        list.names.map((name) => (
          <Pressable key={name} onPress={() => setSelected(name === selected ? null : name)} style={({ pressed }) => [styles.name, pressed && styles.pressed]} accessibilityRole="button" accessibilityState={{ selected: name === selected }}>
            <Text style={[styles.nameText, name === selected && styles.on]}>{name}</Text>
          </Pressable>
        ))
      )}
      {selected === null ? null : <FileText projectId={projectId} job={job} name={selected} />}
    </Section>
  );
}

const styles = StyleSheet.create({
  name: { paddingVertical: 6 },
  nameText: { color: colors.textDim, fontSize: 13, fontFamily: mono },
  on: { color: colors.accent },
  pressed: { backgroundColor: colors.raised },
  note: { color: colors.textFaint, fontSize: 13, paddingVertical: spacing.xs },
  error: { color: colors.danger },
  file: { marginTop: spacing.sm, gap: spacing.xs },
  mono: { color: colors.text, fontSize: 12, lineHeight: 15, fontFamily: mono },
});
