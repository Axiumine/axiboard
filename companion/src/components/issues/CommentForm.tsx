// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { router, Stack } from 'expo-router';
import { useState } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';

import { ChatMarkdown } from '@/components/chat/ChatMarkdown';
import { Chips, ErrorText, Field, formStyles, Hint, PrimaryButton } from '@/components/form';
import { useAreaWidth } from '@/layout/size';
import { useConnection } from '@/store/connection';
import { colors, spacing } from '@/theme';

/**
 * Writing a comment, or a reply to a thread: Write and Preview, as on GitHub and GitLab. `onSend` resolves to what went
 * wrong, or null once it is there; then the screen closes. Without it there is nowhere to send it.
 */
export function CommentForm({ name, placeholder, service, onSend }: { name: string; placeholder: string; service: 'GitHub' | 'GitLab'; onSend: ((text: string) => Promise<string | null>) | null }) {
  const [text, setText] = useState('');
  const [tab, setTab] = useState<'write' | 'preview'>('write');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const online = useConnection((c) => c.status.state === 'online');
  const width = useAreaWidth();

  const send = async () => {
    if (!onSend || busy) return;
    if (!text.trim()) {
      setError('Write something first.');
      return;
    }
    setBusy(true);
    setError('');
    try {
      const failure = await onSend(text);
      if (failure) setError(failure);
      else router.back();
    } finally {
      setBusy(false);
    }
  };

  return (
    <ScrollView style={formStyles.screen} contentContainerStyle={formStyles.content} keyboardShouldPersistTaps="handled">
      <Stack.Screen options={{ title: name }} />
      <Chips
        items={[
          { key: 'write', label: 'Write' },
          { key: 'preview', label: 'Preview' },
        ]}
        selected={tab}
        onSelect={setTab}
      />
      {tab === 'write' ? (
        <Field
          value={text}
          onChangeText={(value) => {
            setText(value);
            setError('');
          }}
          multiline
          autoFocus
          autoCapitalize="sentences"
          autoCorrect
          spellCheck
          placeholder={placeholder}
          style={styles.input}
          accessibilityLabel={name}
        />
      ) : (
        <View style={styles.preview}>{text.trim() ? <ChatMarkdown text={text} width={width - spacing.lg * 2 - spacing.md * 2} /> : <Text style={formStyles.empty}>Nothing to preview.</Text>}</View>
      )}
      <Hint>
        Markdown is supported. It shows on {service} as {service} renders it.
      </Hint>
      <ErrorText>{error}</ErrorText>
      <PrimaryButton label={name} busyLabel="Sending…" busy={busy} disabled={!online || busy || !onSend} onPress={send} />
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  input: { minHeight: 220, fontSize: 15, lineHeight: 21 },
  preview: { minHeight: 220, backgroundColor: colors.surface, borderRadius: 6, padding: spacing.md },
});
