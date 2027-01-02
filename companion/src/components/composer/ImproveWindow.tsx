// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { useEffect, useState } from 'react';
import { ActivityIndicator, ScrollView, StyleSheet, Text, View } from 'react-native';

import { PrimaryButton } from '@/components/form';
import { usePromptImproverInfo } from '@/prompt-improver/queries';
import { colors, spacing } from '@/theme';
import { putDraft, readDraft } from '@/windows/draft-link';
import { ImproveBody } from './ImproveDialog';

/** The prompt of a session's field, improved in a window of its own: the rewrite goes back to that field, whatever session the main window shows by then. */
export function ImproveWindow({ sessionId, draftId, runtime }: { sessionId: string; draftId: string; runtime: string }) {
  const settings = usePromptImproverInfo().data?.settings;
  const [text, setText] = useState<string | null>(null);
  const [isPut, setPut] = useState(false);
  useEffect(() => {
    if (text === null) void readDraft(draftId).then(setText);
  }, [draftId, text]);
  if (isPut) {
    return (
      <View style={styles.done}>
        <Text style={styles.text}>{'The prompt is in the field of the session. Nothing was sent.'}</Text>
        <PrimaryButton
          label="Improve it again"
          onPress={() => {
            setText(null);
            setPut(false);
          }}
        />
      </View>
    );
  }
  if (!settings || text === null) return <ActivityIndicator color={colors.accent} style={styles.done} />;
  return (
    <ScrollView contentContainerStyle={styles.page} keyboardShouldPersistTaps="handled">
      <ImproveBody
        sessionId={sessionId}
        runtime={runtime}
        settings={settings}
        text={text}
        onUse={(improved) => {
          putDraft(draftId, improved);
          setPut(true);
        }}
      />
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  page: { paddingVertical: spacing.lg },
  done: { padding: spacing.xl, gap: spacing.md },
  text: { color: colors.text, fontSize: 15 },
});
