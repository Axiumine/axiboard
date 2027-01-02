// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { router, Stack } from 'expo-router';
import { useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import { ChatMarkdown } from '@/components/chat/ChatMarkdown';
import { Chips, ErrorText, Field, formStyles, Hint, PrimaryButton } from '@/components/form';
import { useAreaWidth } from '@/layout/size';
import { useConnection } from '@/store/connection';
import { colors, spacing } from '@/theme';

/** Resolves to what went wrong, or null once it is done. */
export type SendText = (text: string) => Promise<string | null>;

type Props = {
  name: string;
  /** The button's words, when they are not the screen's name. */
  button?: string;
  placeholder: string;
  service: 'GitHub' | 'GitLab';
  /** The text to change; without it a new one is written. */
  initial?: string;
  /** Hears each change of the text, to keep it as a draft. */
  onText?: (text: string) => void;
  /** A description may be left empty. */
  mayBeEmpty?: boolean;
  /** Without it there is nowhere to send it. */
  onSend: SendText | null;
  /** What else may be done with the text there is, or with none: closing with a comment. */
  also?: readonly { label: string; destructive?: boolean; onSend: SendText | null }[];
};

/** Writing a comment, a reply to a thread or a description: Write and Preview, as on GitHub and GitLab. Sent, the screen closes. */
export function CommentForm({ name, button = name, placeholder, service, initial = '', onText, mayBeEmpty = false, onSend, also = [] }: Props) {
  const [text, setText] = useState(initial);
  const [tab, setTab] = useState<'write' | 'preview'>('write');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const online = useConnection((c) => c.status.state === 'online');
  const width = useAreaWidth();

  const send = async (by: SendText | null, needsText: boolean) => {
    if (!by || busy) return;
    if (needsText && !text.trim()) {
      setError('Write something first.');
      return;
    }
    setBusy(true);
    setError('');
    try {
      const failure = await by(text);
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
            onText?.(value);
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
      <PrimaryButton label={button} busyLabel="Sending…" busy={busy} disabled={!online || busy || !onSend} onPress={() => send(onSend, !mayBeEmpty)} />
      {also.map((other) => (
        <Pressable key={other.label} onPress={() => send(other.onSend, false)} disabled={!online || busy || !other.onSend} style={styles.other} accessibilityRole="button">
          <Text style={[styles.otherText, other.destructive && { color: colors.danger }]}>{other.label}</Text>
        </Pressable>
      ))}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  input: { minHeight: 220, fontSize: 15, lineHeight: 21 },
  other: { alignItems: 'center', paddingVertical: 13, borderRadius: 10, borderWidth: 1, borderColor: colors.border, marginTop: spacing.sm },
  otherText: { color: colors.text, fontSize: 15, fontWeight: '600' },
  preview: { minHeight: 220, backgroundColor: colors.surface, borderRadius: 6, padding: spacing.md },
});
