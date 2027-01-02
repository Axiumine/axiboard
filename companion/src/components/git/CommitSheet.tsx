// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { useState } from 'react';
import { ActivityIndicator, Modal, Pressable, StyleSheet, Text, View } from 'react-native';

import { ModalKeyboard } from '@/components/ModalKeyboard';
import { VoiceInput } from '@/components/voice-field/VoiceInput';
import { useDialogRoom } from '@/layout/useModalKeyboard';
import { canCommitWith, clearCommitDraft, commitDraft, MAX_MESSAGE, setCommitDraft } from '@/git/commit';
import { commitStaged } from '@/git/stage-requests';
import { request, useCapability } from '@/store/connection';
import { ask } from '@/worktrees/queries';
import { colors, spacing } from '@/theme';

/**
 * The message of a commit of what is staged in one repository, in a dialog.
 * What is typed is kept per repository while the app runs, so closing the
 * dialog (or a failed commit) and opening it again finds the text. While the
 * computer commits (its hooks can take minutes) nothing in it can be changed
 * or closed, and Stop ends the commit and its hooks. `branch` is the one shown: the computer refuses when it changed.
 */
export function CommitSheet(props: CommitSheetProps) {
  // Built when shown, so its text starts from the repository's draft and it holds no error from the last time.
  return props.visible ? <CommitDialog {...props} /> : null;
}

type CommitSheetProps = {
  visible: boolean;
  projectId: string;
  folder: string;
  branch: string;
  /** A line under the title: what is committed ("3 staged files"). */
  summary?: string;
  onClose: () => void;
  /** After a commit went through. */
  onCommitted: () => void;
};

function CommitDialog({ projectId, folder, branch, summary, onClose, onCommitted }: CommitSheetProps) {
  const [message, setMessage] = useState(() => commitDraft(projectId, folder));
  const [running, setRunning] = useState(false);
  const [stopping, setStopping] = useState(false);
  const canStop = useCapability('cancel-git-graph-action');
  const [error, setError] = useState('');
  // With the keyboard taking most of the window (a phone held sideways) the buttons go up beside the title, and the summary goes.
  const { tight } = useDialogRoom();

  const change = (text: string) => {
    setMessage(text);
    setCommitDraft(projectId, folder, text);
  };

  const canWrite = useCapability('get-project-git-commit-message');
  const [writing, setWriting] = useState(false);
  // As the desktop's button: the computer writes a message from what is staged, by rules.
  const write = async () => {
    setWriting(true);
    setError('');
    const answer = await ask<{ ok?: boolean; error?: string; empty?: boolean; message?: string }>('get-project-git-commit-message', [projectId, folder]);
    setWriting(false);
    if (answer.ok && answer.message) change(answer.message);
    else setError(answer.empty ? 'Nothing is staged to write a message for.' : answer.error || 'No message could be written.');
  };
  const writeButton = canWrite ? (
    <Pressable
      onPress={() => {
        void write();
      }}
      disabled={running || writing}
      style={[styles.write, (running || writing) && styles.off]}
      accessibilityRole="button"
      accessibilityState={{ busy: writing }}
    >
      {writing ? <ActivityIndicator size="small" color={colors.accent} /> : null}
      <Text style={styles.buttonText}>{writing ? 'Writing…' : 'Write commit message'}</Text>
    </Pressable>
  ) : null;

  const submit = async () => {
    if (running || !canCommitWith(message)) return;
    setRunning(true);
    setError('');
    const outcome = await commitStaged(projectId, folder, message.trim(), branch);
    setRunning(false);
    setStopping(false);
    if (!outcome.ok) {
      setError(outcome.error);
      return;
    }
    clearCommitDraft(projectId, folder);
    setMessage('');
    onClose();
    onCommitted();
  };

  const close = () => {
    if (!running) onClose();
  };
  // As Cancel on the computer, while Git and the hooks run: the commit then says that it was stopped.
  const stop = () => {
    setStopping(true);
    request('cancel-git-graph-action', [projectId, folder, 'commitStaged']).catch(() => setStopping(false));
  };
  const ready = canCommitWith(message) && !running && !writing;

  const buttons = (
    <View style={styles.actions}>
      {running ? <ActivityIndicator size="small" color={colors.accent} /> : null}
      {running && canStop ? (
        <Pressable onPress={stop} disabled={stopping} style={[styles.button, stopping && styles.off]} accessibilityRole="button" accessibilityState={{ disabled: stopping }}>
          <Text style={[styles.buttonText, { color: colors.danger }]}>{stopping ? 'Stopping…' : 'Stop'}</Text>
        </Pressable>
      ) : (
        <Pressable onPress={close} disabled={running} style={[styles.button, running && styles.off]} accessibilityRole="button">
          <Text style={[styles.buttonText, { color: colors.textDim }]}>Cancel</Text>
        </Pressable>
      )}
      <Pressable onPress={submit} disabled={!ready} style={[styles.button, !ready && styles.off]} accessibilityRole="button" accessibilityState={{ disabled: !ready }}>
        <Text style={styles.buttonText}>{running ? 'Committing…' : 'Commit'}</Text>
      </Pressable>
    </View>
  );
  return (
    <Modal visible transparent animationType="fade" onRequestClose={close} statusBarTranslucent navigationBarTranslucent>
      <ModalKeyboard style={[styles.backdrop, tight && styles.backdropTight]}>
        <View style={[styles.dialog, tight && styles.dialogTight]}>
          {tight ? (
            <View style={styles.head}>
              <Text style={styles.title}>Commit</Text>
              {buttons}
            </View>
          ) : (
            <Text style={styles.title}>Commit</Text>
          )}
          {summary && !tight ? <Text style={styles.summary}>{summary}</Text> : null}
          <VoiceInput
            value={message}
            onChangeText={change}
            editable={!running && !writing}
            autoFocus
            disableFullscreenUI
            multiline
            maxLength={MAX_MESSAGE}
            placeholder="Message"
            placeholderTextColor={colors.textFaint}
            textAlignVertical="top"
            style={[styles.input, tight && styles.inputTight]}
            accessibilityLabel="Commit message"
          />
          {writeButton}
          {error ? (
            <Text style={styles.error} accessibilityRole="alert" numberOfLines={tight ? 1 : undefined}>
              {error}
            </Text>
          ) : null}
          {tight ? null : buttons}
        </View>
      </ModalKeyboard>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.5)', justifyContent: 'center', padding: spacing.xl },
  dialog: { backgroundColor: colors.raised, borderRadius: 10, padding: spacing.lg, gap: spacing.md },
  backdropTight: { padding: spacing.sm },
  dialogTight: { padding: spacing.sm, gap: spacing.xs },
  head: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: spacing.sm },
  title: { color: colors.text, fontSize: 17, fontWeight: '600' },
  summary: { color: colors.textDim, fontSize: 13 },
  input: {
    color: colors.text,
    fontSize: 15,
    minHeight: 120,
    maxHeight: 260,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 6,
    paddingHorizontal: spacing.md,
    paddingVertical: 10,
    backgroundColor: colors.surface,
  },
  inputTight: { minHeight: 44, maxHeight: 64 },
  error: { color: colors.danger, fontSize: 13, lineHeight: 18 },
  actions: { flexDirection: 'row', alignItems: 'center', justifyContent: 'flex-end', gap: spacing.sm },
  button: { paddingHorizontal: spacing.md, paddingVertical: spacing.sm },
  off: { opacity: 0.4 },
  write: { flexDirection: 'row', alignItems: 'center', alignSelf: 'flex-start', gap: spacing.sm, paddingVertical: spacing.xs },
  buttonText: { color: colors.accent, fontSize: 15, fontWeight: '600' },
});
