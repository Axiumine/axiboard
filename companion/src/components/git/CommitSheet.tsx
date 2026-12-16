// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { useState } from 'react';
import { ActivityIndicator, KeyboardAvoidingView, Modal, Platform, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';

import { canCommitWith, clearCommitDraft, commitDraft, MAX_MESSAGE, setCommitDraft } from '@/git/commit';
import { commitStaged } from '@/git/stage-requests';
import { colors, spacing } from '@/theme';

/**
 * The message of a commit of what is staged in one repository, in a dialog.
 * What is typed is kept per repository while the app runs, so closing the
 * dialog (or a failed commit) and opening it again finds the text. While the
 * computer commits (its hooks can take minutes) nothing in it can be changed
 * or closed. `branch` is the one shown: the computer refuses when it changed.
 */
export function CommitSheet(props: CommitSheetProps) {
  // Built when shown, so its text starts from the repository's draft and it holds no error from the last time.
  return props.visible ? <CommitDialog {...props} /> : null;
}

type CommitSheetProps = {
  visible: boolean; projectId: string; folder: string; branch: string;
  /** A line under the title: what is committed ("3 staged files"). */
  summary?: string;
  onClose: () => void;
  /** After a commit went through. */
  onCommitted: () => void;
};

function CommitDialog({ projectId, folder, branch, summary, onClose, onCommitted }: CommitSheetProps) {
  const [message, setMessage] = useState(() => commitDraft(projectId, folder));
  const [running, setRunning] = useState(false);
  const [error, setError] = useState('');

  const change = (text: string) => {
    setMessage(text);
    setCommitDraft(projectId, folder, text);
  };

  const submit = async () => {
    if (running || !canCommitWith(message)) return;
    setRunning(true);
    setError('');
    const outcome = await commitStaged(projectId, folder, message.trim(), branch);
    setRunning(false);
    if (!outcome.ok) { setError(outcome.error); return; }
    clearCommitDraft(projectId, folder);
    setMessage('');
    onClose();
    onCommitted();
  };

  const close = () => { if (!running) onClose(); };
  const ready = canCommitWith(message) && !running;

  return (
    <Modal visible transparent animationType="fade" onRequestClose={close}>
      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={styles.backdrop}>
        <View style={styles.dialog}>
          <Text style={styles.title}>Commit</Text>
          {summary ? <Text style={styles.summary}>{summary}</Text> : null}
          <TextInput
            value={message}
            onChangeText={change}
            editable={!running}
            autoFocus
            multiline
            maxLength={MAX_MESSAGE}
            placeholder="Message"
            placeholderTextColor={colors.textFaint}
            textAlignVertical="top"
            style={styles.input}
            accessibilityLabel="Commit message"
          />
          {error ? <Text style={styles.error} accessibilityRole="alert">{error}</Text> : null}
          <View style={styles.actions}>
            {running ? <ActivityIndicator size="small" color={colors.accent} /> : null}
            <Pressable onPress={close} disabled={running} style={[styles.button, running && styles.off]} accessibilityRole="button">
              <Text style={[styles.buttonText, { color: colors.textDim }]}>Cancel</Text>
            </Pressable>
            <Pressable onPress={submit} disabled={!ready} style={[styles.button, !ready && styles.off]} accessibilityRole="button" accessibilityState={{ disabled: !ready }}>
              <Text style={styles.buttonText}>{running ? 'Committing…' : 'Commit'}</Text>
            </Pressable>
          </View>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.5)', justifyContent: 'center', padding: spacing.xl },
  dialog: { backgroundColor: colors.raised, borderRadius: 14, padding: spacing.lg, gap: spacing.md },
  title: { color: colors.text, fontSize: 16, fontWeight: '600' },
  summary: { color: colors.textDim, fontSize: 13 },
  input: {
    color: colors.text,
    fontSize: 15,
    minHeight: 120,
    maxHeight: 260,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 8,
    paddingHorizontal: spacing.md,
    paddingVertical: 10,
    backgroundColor: colors.surface,
  },
  error: { color: colors.danger, fontSize: 13, lineHeight: 18 },
  actions: { flexDirection: 'row', alignItems: 'center', justifyContent: 'flex-end', gap: spacing.sm },
  button: { paddingHorizontal: spacing.md, paddingVertical: spacing.sm },
  off: { opacity: 0.4 },
  buttonText: { color: colors.accent, fontSize: 15, fontWeight: '600' },
});
