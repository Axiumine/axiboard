// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { useState } from 'react';
import { ScrollView, StyleSheet, Text } from 'react-native';

import { ErrorText, Field, PrimaryButton } from '@/components/form';
import { DialogButton, DialogFrame } from '@/components/notifications/DialogFrame';
import { hasWords } from '@/factory/jobs-model';
import { colors, spacing } from '@/theme';

/**
 * The box of words of the Factory tab (an answer, feedback, the changes asked of a spec, the reason to reject, the question to ask):
 * a few lines, a new line on Return, and a Send button. It stays open with the words in it until the computer took the request, and
 * shows the computer's refusal under the box, as the desktop's composer does. The caller draws it only while the user writes, so each
 * time it opens the box is empty.
 */
export function FactoryWordsSheet({ title, message, placeholder, confirm, destructive, error, busy, onSend, onClose }: {
  title: string;
  message?: string | undefined;
  placeholder?: string | undefined;
  confirm: string;
  destructive?: boolean | undefined;
  error: string | null;
  busy: boolean;
  onSend: (text: string) => void;
  onClose: () => void;
}) {
  const [text, setText] = useState('');
  return (
    <DialogFrame title={title} onClose={onClose} actions={<DialogButton label="Cancel" onPress={onClose} />}>
      <ScrollView style={styles.body} keyboardShouldPersistTaps="handled">
        {message ? <Text style={styles.message}>{message}</Text> : null}
        <Field
          value={text} onChangeText={setText} multiline numberOfLines={4} autoFocus autoCapitalize="sentences" autoCorrect spellCheck
          placeholder={placeholder} style={styles.input} accessibilityLabel={title}
        />
        <ErrorText>{error}</ErrorText>
        <PrimaryButton label={confirm} danger={destructive} busy={busy} disabled={!hasWords(text)} onPress={() => onSend(text.trim())} />
      </ScrollView>
    </DialogFrame>
  );
}

const styles = StyleSheet.create({
  body: { flexGrow: 0 },
  message: { color: colors.textDim, fontSize: 13, lineHeight: 18, marginBottom: spacing.sm },
  input: { minHeight: 96, marginBottom: spacing.sm },
});
