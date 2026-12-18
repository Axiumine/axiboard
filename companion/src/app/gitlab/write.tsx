// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { router, Stack, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';

import { refFrom } from '@/components/gitlab/parts';
import { ChatMarkdown } from '@/components/chat/ChatMarkdown';
import { Chips, ErrorText, Field, formStyles, Hint, PrimaryButton } from '@/components/form';
import { editIssue, editMergeRequest, setGitlabNotice } from '@/gitlab/queries';
import { useAreaWidth } from '@/layout/size';
import { useConnection } from '@/store/connection';
import { colors, spacing } from '@/theme';

/**
 * Writing on a merge request or an issue: a new comment, or a reply to a thread of a merge request. Write and Preview,
 * as on GitLab; Markdown is supported and shows as GitLab renders it.
 */
export default function GitlabWriteScreen() {
  const params = useLocalSearchParams<{ projectId: string; folder: string; remote?: string; target: 'mr' | 'issue'; number: string; thread?: string }>();
  const ref = refFrom(params);
  const number = Number(params.number);
  const reply = !!params.thread;
  const [text, setText] = useState('');
  const [tab, setTab] = useState<'write' | 'preview'>('write');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const online = useConnection((c) => c.status.state === 'online');
  const width = useAreaWidth();
  const name = reply ? 'Reply' : 'Comment';

  const send = async () => {
    if (!ref || busy) return;
    if (!text.trim()) { setError('Write something first.'); return; }
    setBusy(true);
    setError('');
    try {
      const answer = params.target === 'issue'
        ? await editIssue(ref, { kind: 'comment', number, body: text })
        : await editMergeRequest(ref, reply ? { kind: 'reply', iid: number, discussionId: params.thread, body: text } : { kind: 'comment', iid: number, body: text });
      if (!answer.ok) { setError(answer.error || 'GitLab did not take it.'); return; }
      setGitlabNotice(ref.projectId, { kind: 'ok', text: answer.message || 'Done.' });
      router.back();
    } finally {
      setBusy(false);
    }
  };

  return (
    <ScrollView style={formStyles.screen} contentContainerStyle={formStyles.content} keyboardShouldPersistTaps="handled">
      <Stack.Screen options={{ title: name }} />
      <Chips items={[{ key: 'write', label: 'Write' }, { key: 'preview', label: 'Preview' }]} selected={tab} onSelect={setTab} />
      {tab === 'write' ? (
        <Field value={text} onChangeText={(value) => { setText(value); setError(''); }} multiline autoFocus autoCapitalize="sentences" autoCorrect spellCheck placeholder={reply ? 'Reply to the thread' : 'Leave a comment'} style={styles.input} accessibilityLabel={name} />
      ) : (
        <View style={styles.preview}>
          {text.trim() ? <ChatMarkdown text={text} width={width - spacing.lg * 2 - spacing.md * 2} /> : <Text style={formStyles.empty}>Nothing to preview.</Text>}
        </View>
      )}
      <Hint>Markdown is supported. It shows on GitLab as GitLab renders it.</Hint>
      <ErrorText>{error}</ErrorText>
      <PrimaryButton label={name} busyLabel="Sending…" busy={busy} disabled={!online || busy || !ref} onPress={send} />
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  input: { minHeight: 220, fontSize: 15, lineHeight: 21 },
  preview: { minHeight: 220, backgroundColor: colors.surface, borderRadius: 8, padding: spacing.md },
});
