// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { useQuery } from '@tanstack/react-query';
import { Stack, useLocalSearchParams } from 'expo-router';
import { ActivityIndicator, StyleSheet, Text, View } from 'react-native';

import { MarkdownPreview } from '@/components/files/MarkdownPreview';
import { HeaderButton } from '@/components/HeaderButton';
import { act } from '@/projects/queries';
import { useConnection } from '@/store/connection';
import { colors, spacing } from '@/theme';

/**
 * "Squad messages" of a session's menu: who is in its squad, what each one is doing, the files they claimed and every
 * message, as the computer writes them when asked.
 */
export default function SquadMessagesScreen() {
  const { sessionId } = useLocalSearchParams<{ sessionId: string }>();
  const online = useConnection((s) => s.status.state === 'online');
  const { data, error, isFetching, refetch } = useQuery({
    queryKey: ['squad-messages', sessionId],
    queryFn: async () => (await act<{ text: string }>('read-squad-messages', [sessionId])).text,
    enabled: online,
    // No event says that one was sent: read again each time it is opened.
    staleTime: 0,
  });
  return (
    <View style={styles.screen}>
      <Stack.Screen options={{ title: 'Squad messages', headerRight: () => <HeaderButton icon="refresh-outline" onPress={() => void refetch()} disabled={isFetching || !online} accessibilityLabel="Read the messages again" /> }} />
      {error ? <Text style={styles.note}>{error.message}</Text> : null}
      {data === undefined ? error ? null : <ActivityIndicator style={styles.note} color={colors.accent} /> : <MarkdownPreview root="" path="" content={data} />}
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.background },
  note: { color: colors.textDim, textAlign: 'center', padding: spacing.lg },
});
