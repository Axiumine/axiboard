// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { useState } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';

import { Chips, Field } from '@/components/form';
import type { GitlabRef } from '@/gitlab/model';
import { useCiFile } from '@/gitlab/queries';
import { colors, spacing } from '@/theme';
import { Loading, Problem, s } from './parts';

const VIEWS = [
  { key: 'file', label: 'The file' },
  { key: 'merged', label: 'Merged YAML' },
] as const;

/** The CI/CD file at a branch or tag, GitLab's own check of it, and the merged YAML. Read only, as on the desktop. */
export function CiFileView({ gitlabRef }: { gitlabRef: GitlabRef }) {
  const [typed, setTyped] = useState<string | null>(null);
  const [at, setAt] = useState<string | undefined>(undefined);
  const [view, setView] = useState<'file' | 'merged'>('file');
  const query = useCiFile(gitlabRef, at);
  const answer = query.data;
  const file = answer?.ok ? answer : null;
  const merged = file?.lint?.mergedYaml ?? null;
  const text = view === 'merged' && merged !== null ? merged : (file?.text ?? null);
  const open = () => {
    if (typed?.trim()) setAt(typed.trim());
  };

  return (
    <ScrollView style={s.screen} contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
      <View style={styles.pad}>
        <Field value={typed ?? file?.ref ?? ''} onChangeText={setTyped} onEndEditing={open} placeholder="Branch or tag" autoCapitalize="none" autoCorrect={false} mono />
      </View>
      {query.error ? <Problem title="CI/CD file" text={query.error.message} onRetry={() => query.refetch()} /> : null}
      {answer && !answer.ok ? <Problem title="CI/CD file" text={answer.error || 'The file could not be read.'} onRetry={() => query.refetch()} /> : null}
      {!answer && !query.error ? <Loading text="Reading the CI/CD file…" /> : null}
      {file ? (
        <View style={styles.pad}>
          <Text style={s.mono}>
            {file.path} @ {file.ref}
          </Text>
          {file.lint ? (
            <Text style={[s.text, { color: file.lint.valid ? colors.running : colors.danger }]}>{file.lint.valid ? 'GitLab says this CI/CD configuration is valid.' : 'GitLab says this CI/CD configuration is not valid.'}</Text>
          ) : file.lintError ? (
            <Text style={s.faint}>GitLab could not check the file: {file.lintError}</Text>
          ) : null}
          {(file.lint?.errors ?? []).map((line) => (
            <Text key={line} style={[s.faint, { color: colors.danger }]}>
              {line}
            </Text>
          ))}
          {(file.lint?.warnings ?? []).map((line) => (
            <Text key={line} style={[s.faint, { color: colors.attention }]}>
              {line}
            </Text>
          ))}
          {file.lint?.includes.length ? <Text style={s.faint}>Includes: {file.lint.includes.map((i) => `${i.location} (${i.type})`).join(', ')}</Text> : null}
          {merged !== null ? <Chips items={VIEWS} selected={view} onSelect={setView} /> : null}
          {text === null ? <Text style={s.faint}>{file.note ?? 'There is no file to show.'}</Text> : null}
        </View>
      ) : null}
      {text !== null ? (
        <ScrollView horizontal contentContainerStyle={styles.pad}>
          <Text style={styles.code} selectable>
            {text}
          </Text>
        </ScrollView>
      ) : null}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  content: { paddingBottom: 48 },
  pad: { paddingHorizontal: spacing.lg, paddingTop: spacing.sm, gap: spacing.xs },
  code: { fontFamily: 'Menlo', fontSize: 12, lineHeight: 18, color: colors.text },
});
