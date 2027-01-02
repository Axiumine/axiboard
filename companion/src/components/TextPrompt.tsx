// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { useState } from 'react';
import { Modal, Pressable, StyleSheet, Text, View } from 'react-native';

import { ModalKeyboard } from '@/components/ModalKeyboard';
import { VoiceInput } from '@/components/voice-field/VoiceInput';
import { useDialogRoom } from '@/layout/useModalKeyboard';
import { colors, spacing } from '@/theme';

/**
 * A small dialog with one text field. Resolves through onSubmit with the
 * trimmed text. `message` is a line under the title. With `canSubmit` the
 * confirm button waits until the text passes it (a word to type, say), and
 * `destructive` paints it as a removal. A `multiline` field takes a text of
 * several lines, given as it was written.
 */
export function TextPrompt({
  visible,
  title,
  message,
  placeholder,
  initialValue = '',
  confirm = 'Save',
  onSubmit,
  onClose,
  canSubmit,
  destructive,
  autoCapitalize,
  multiline,
}: {
  visible: boolean;
  title: string;
  message?: string;
  placeholder?: string;
  initialValue?: string;
  confirm?: string;
  onSubmit: (value: string) => void;
  onClose: () => void;
  canSubmit?: (value: string) => boolean;
  destructive?: boolean;
  autoCapitalize?: 'none' | 'sentences' | 'words' | 'characters';
  multiline?: boolean;
}) {
  const [value, setValue] = useState(initialValue);
  const ready = !canSubmit || canSubmit(value);
  const submit = () => {
    if (!ready) return;
    onClose();
    onSubmit(multiline ? value : value.trim());
  };
  // With the keyboard taking most of the window (a phone held sideways) the field and the buttons share a row.
  const { tight } = useDialogRoom();
  const buttons = (
    <View style={styles.actions}>
      <Pressable onPress={onClose} style={styles.button} accessibilityRole="button">
        <Text style={[styles.buttonText, { color: colors.textDim }]}>Cancel</Text>
      </Pressable>
      <Pressable onPress={submit} disabled={!ready} style={[styles.button, !ready && styles.buttonOff]} accessibilityRole="button" accessibilityState={{ disabled: !ready }}>
        <Text style={[styles.buttonText, destructive && { color: colors.danger }]}>{confirm}</Text>
      </Pressable>
    </View>
  );
  const field = (
    <VoiceInput
      value={value}
      onChangeText={setValue}
      autoFocus
      disableFullscreenUI
      selectTextOnFocus
      multiline={multiline}
      // In a text of several lines the return key makes a new line.
      onSubmitEditing={multiline ? undefined : submit}
      returnKeyType={multiline ? undefined : 'done'}
      placeholder={placeholder}
      autoCapitalize={autoCapitalize}
      autoCorrect={autoCapitalize === 'none' ? false : undefined}
      style={[styles.input, multiline && styles.lines, tight && styles.grow]}
      placeholderTextColor={colors.textFaint}
    />
  );
  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose} onShow={() => setValue(initialValue)} statusBarTranslucent navigationBarTranslucent>
      <ModalKeyboard style={[styles.backdrop, tight && styles.backdropTight]}>
        <View style={[styles.dialog, tight && styles.dialogTight]}>
          <Text style={styles.title}>{title}</Text>
          {message && !tight ? <Text style={styles.message}>{message}</Text> : null}
          {/* One row view whichever way the dialog is packed: a field that changes place is mounted again, loses its focus, and its autoFocus raises the keyboard again. */}
          <View style={tight ? styles.row : styles.stack}>
            {field}
            {buttons}
          </View>
        </View>
      </ModalKeyboard>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.5)', justifyContent: 'center', padding: spacing.xl },
  // A card of its own width on a wide window (a tablet, Axiboard Remote), not a bar across it.
  dialog: { backgroundColor: colors.raised, borderRadius: 10, padding: spacing.lg, gap: spacing.md, width: '100%', maxWidth: 480, alignSelf: 'center' },
  backdropTight: { padding: spacing.sm },
  dialogTight: { padding: spacing.sm, gap: spacing.xs, maxWidth: 640 },
  row: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  stack: { gap: spacing.md },
  grow: { flex: 1 },
  title: { color: colors.text, fontSize: 17, fontWeight: '600' },
  message: { color: colors.textDim, fontSize: 13, lineHeight: 18 },
  input: {
    color: colors.text,
    fontSize: 15,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 6,
    paddingHorizontal: spacing.md,
    paddingVertical: 10,
    backgroundColor: colors.surface,
  },
  lines: { minHeight: 88, maxHeight: 160, textAlignVertical: 'top' },
  actions: { flexDirection: 'row', justifyContent: 'flex-end', gap: spacing.sm },
  button: { paddingHorizontal: spacing.md, paddingVertical: spacing.sm },
  buttonOff: { opacity: 0.4 },
  buttonText: { color: colors.accent, fontSize: 15, fontWeight: '600' },
});
