// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { ChatMarkdown } from '@/components/chat/ChatMarkdown';
import { Chips, Field, formStyles } from '@/components/form';
import { useAreaWidth } from '@/layout/size';
import { colors, spacing } from '@/theme';

/** A description in Markdown, written and previewed, as on GitHub and GitLab. */
export function BodyField({ value, onChange, placeholder }: { value: string; onChange: (value: string) => void; placeholder: string }) {
  const [tab, setTab] = useState<'write' | 'preview'>('write');
  const width = useAreaWidth();
  return (
    <>
      <Chips
        items={[
          { key: 'write', label: 'Write' },
          { key: 'preview', label: 'Preview' },
        ]}
        selected={tab}
        onSelect={setTab}
      />
      {tab === 'write' ? (
        <Field value={value} onChangeText={onChange} multiline autoCapitalize="sentences" autoCorrect spellCheck placeholder={placeholder} style={styles.input} accessibilityLabel="Description" />
      ) : (
        <View style={styles.preview}>{value.trim() ? <ChatMarkdown text={value} width={width - spacing.lg * 2 - spacing.md * 2} /> : <Text style={formStyles.empty}>Nothing to preview.</Text>}</View>
      )}
    </>
  );
}

const styles = StyleSheet.create({
  input: { minHeight: 140 },
  preview: { minHeight: 140, backgroundColor: colors.surface, borderRadius: 8, padding: spacing.md },
});
