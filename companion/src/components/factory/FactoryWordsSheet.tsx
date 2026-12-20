// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { ScrollView, StyleSheet, Text, View } from 'react-native';

import { ErrorText, Field, PrimaryButton } from '@/components/form';
import { DialogButton, DialogFrame, useDialogTight } from '@/components/notifications/DialogFrame';
import { hasWords } from '@/factory/jobs-model';
import { colors, spacing } from '@/theme';

/**
 * The box of words of the Factory tab (an answer, feedback, the changes asked of a spec, the reason to reject, the question to ask):
 * a few lines, a new line on Return, and a Send button. It stays open with the words in it until the computer took the request, and
 * shows the computer's refusal under the box, as the desktop's composer does. The caller draws it only while the user writes, and keeps
 * the words (`text`), so a box that is drawn again, after the computer was gone for a while, has them still. With the keyboard taking most of the window (a phone held sideways) the box and the Send button
 * share a row, and the side note goes: the box and the button stay in sight.
 */
export function FactoryWordsSheet(props: WordsProps) {
  return (
    <DialogFrame title={props.title} onClose={props.onClose} actions={<DialogButton label="Cancel" onPress={props.onClose} />}>
      <Words {...props} />
    </DialogFrame>
  );
}

type WordsProps = {
  text: string;
  onText: (text: string) => void;
  title: string;
  message?: string | undefined;
  placeholder?: string | undefined;
  confirm: string;
  destructive?: boolean | undefined;
  error: string | null;
  busy: boolean;
  onSend: (text: string) => void;
  onClose: () => void;
};

/** The words box and its button, inside the dialog: it knows whether the dialog is packed. */
function Words({ text, onText, title, message, placeholder, confirm, destructive, error, busy, onSend }: WordsProps) {
  const tight = useDialogTight();
  const field = (
    <Field
      value={text} onChangeText={onText} multiline numberOfLines={tight ? 1 : 4} autoFocus autoCapitalize="sentences" autoCorrect spellCheck
      placeholder={placeholder} style={[styles.input, tight && styles.inputTight]} accessibilityLabel={title}
    />
  );
  const send = <PrimaryButton compact={tight} label={confirm} danger={destructive} busy={busy} disabled={!hasWords(text)} onPress={() => onSend(text.trim())} />;
  return (
    <ScrollView style={styles.body} keyboardShouldPersistTaps="handled">
      {message && !tight ? <Text style={styles.message}>{message}</Text> : null}
      {/* The box keeps its place in the tree whether the dialog is packed or not: a box that moves is mounted again and loses its focus. */}
      <View style={tight ? styles.row : undefined}>
        <View style={tight ? styles.grow : undefined}>{field}</View>
        {tight ? <View style={styles.send}>{send}</View> : null}
      </View>
      <ErrorText>{error}</ErrorText>
      {tight ? null : send}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  body: { flexGrow: 0 },
  message: { color: colors.textDim, fontSize: 13, lineHeight: 18, marginBottom: spacing.sm },
  input: { minHeight: 96, marginBottom: spacing.sm },
  inputTight: { minHeight: 44, maxHeight: 88, marginBottom: 0 },
  row: { flexDirection: 'row', alignItems: 'flex-start', gap: spacing.sm },
  grow: { flex: 1 },
  send: { minWidth: 96 },
});
