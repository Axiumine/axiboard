// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { useQuery } from '@tanstack/react-query';
import { router, Stack, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { ActivityIndicator, Alert, Platform, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { readKnownSources } from '@/overview/queries';
import { act } from '@/projects/queries';
import { useConnection } from '@/store/connection';
import { colors, spacing } from '@/theme';
import { leavesOut } from '@axiboard/shared/agent-setup-text';
import type { DeviceAgentSetupChanges, DeviceAgentSetupFile } from '@axiboard/shared/remote/dto-agent-setup';

const mono = Platform.select({ ios: 'Menlo', default: 'monospace' });
const SIGNS = {
  '+': { color: '#8fd19e', backgroundColor: 'rgba(76,175,143,0.12)' },
  '-': { color: '#f19aa1', backgroundColor: 'rgba(224,108,117,0.12)' },
  '~': { color: colors.accent },
};

function File({ file }: Readonly<{ file: DeviceAgentSetupFile }>) {
  return (
    <View style={styles.file}>
      <Text style={styles.path}>
        {file.path} <Text style={styles.status}>{file.status}</Text>
      </Text>
      {file.readOnComputer ? <Text style={styles.note}>Its text is not sent here: read it on the computer.</Text> : null}
      {file.reordered ? <Text style={styles.note}>Lines were reordered</Text> : null}
      {file.lines.map((line, i) => (
        <Text key={i} style={[styles.line, SIGNS[line.sign]]}>
          {`${line.sign} ${line.line ?? ''}  ${line.sign === '~' ? `${line.text} (value changed)` : line.text}`}
        </Text>
      ))}
    </View>
  );
}

function Changes({ answer }: Readonly<{ answer: Extract<DeviceAgentSetupChanges, { ok: true }> }>) {
  return (
    <>
      {answer.project ? <Text style={styles.project}>{answer.project}</Text> : null}
      <Text style={styles.note}>Secret values are hidden. Open the file on the computer to read it.</Text>
      {leavesOut(answer.files) ? <Text style={styles.warn}>Some of this is hidden or left out, and it can hold code. Read the files before you mark them as reviewed.</Text> : null}
      {answer.files.length ? answer.files.map((file) => <File key={file.path} file={file} />) : <Text style={styles.note}>Nothing has changed since you last reviewed it.</Text>}
    </>
  );
}

/** What changed in a project's agent setup since it was last reviewed, opened by the warning's notification. */
export default function AgentSetupScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const insets = useSafeAreaInsets();
  const online = useConnection((s) => s.status.state === 'online');
  const [marking, setMarking] = useState(false);
  const { data, error, refetch } = useQuery({
    queryKey: ['agent-setup', id],
    queryFn: () => act<DeviceAgentSetupChanges>('get-agent-setup-changes', [id]),
    enabled: online,
    staleTime: 0,
    gcTime: 0,
  });
  const review = data?.ok && data.files.length ? data : null;

  const accept = async (hash: string) => {
    setMarking(true);
    try {
      const done = await act<{ ok: boolean; error?: string }>('accept-agent-setup', [id, hash]);
      if (!done.ok) return;
      void readKnownSources(id, ['setup']);
      router.back();
    } catch (err: any) {
      if (err.message === 'CHANGED') {
        await refetch();
        Alert.alert('It changed again', 'Check the new list.');
      } else Alert.alert('Not marked as reviewed', err.message);
    } finally {
      setMarking(false);
    }
  };

  const confirm = () => {
    if (!review) return;
    const unseen = review.files.filter((file) => file.readOnComputer).map((file) => file.path);
    Alert.alert('Mark as reviewed?', unseen.length ? `You have not read ${unseen.join(', ')} here: it is read on the computer.` : 'Later warnings tell only what changes after this.', [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Mark as reviewed', onPress: () => void accept(review.hash) },
    ]);
  };

  return (
    <View style={styles.screen}>
      <Stack.Screen options={{ title: 'Agent setup changes' }} />
      <ScrollView style={styles.body} contentContainerStyle={styles.content}>
        {data?.ok ? <Changes answer={data} /> : error ? <Text style={styles.warn}>{error.message}</Text> : <ActivityIndicator color={colors.accent} />}
      </ScrollView>
      {review ? (
        <View style={[styles.actions, { paddingBottom: insets.bottom + spacing.md }]}>
          <Pressable onPress={confirm} disabled={marking} style={styles.button} accessibilityRole="button">
            <Text style={styles.buttonText}>Mark as reviewed</Text>
          </Pressable>
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.background },
  body: { flex: 1 },
  content: { padding: spacing.lg, gap: spacing.sm },
  project: { color: colors.text, fontSize: 17, fontWeight: '600' },
  note: { color: colors.textFaint, fontSize: 12.5, lineHeight: 18 },
  warn: { color: colors.attention, fontSize: 13, lineHeight: 18 },
  file: { marginTop: spacing.md, gap: 2 },
  path: { color: colors.text, fontFamily: mono, fontSize: 13 },
  status: { color: colors.textDim },
  line: { fontFamily: mono, fontSize: 12, lineHeight: 17, color: colors.text },
  actions: { padding: spacing.md, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.border, backgroundColor: colors.surface },
  button: { borderRadius: 10, paddingVertical: spacing.md, alignItems: 'center', backgroundColor: colors.running },
  buttonText: { color: colors.onRunning, fontSize: 16, fontWeight: '600' },
});
