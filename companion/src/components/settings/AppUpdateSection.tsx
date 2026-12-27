// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { useQuery } from '@tanstack/react-query';
import * as Linking from 'expo-linking';
import { useState } from 'react';
import { Alert, StyleSheet, Text, View } from 'react-native';

import { FactoryButton } from '@/components/factory/FactoryButton';
import { ErrorText, Hint, formStyles } from '@/components/form';
import { Section } from '@/components/project/Section';
import { queryClient } from '@/remote/query';
import { COMPUTER } from '@/settings/rows';
import { request, useCapability, useConnection } from '@/store/connection';
import { colors, spacing } from '@/theme';
import type { Result } from '@axiboard/shared/remote/contract';

type State = Result<'updater-state'>;

const READ_EVERY_MS = 2000;
/** A download answers only when it ends. */
const DOWNLOAD_TIMEOUT_MS = 30 * 60 * 1000;

// The desktop's words (Settings › Application, the Version row).
const WORDS: Record<State['phase'], (state: State) => string> = {
  idle: () => '',
  checking: () => 'checking…',
  current: () => 'up to date',
  available: ({ version }) => `v${version} available`,
  downloading: ({ version, percent }) => `downloading v${version}, ${Math.round(percent ?? 0)}%`,
  ready: ({ version }) => `v${version} ready, restart to update`,
  installing: ({ version }) => `installing v${version}…`,
  failed: ({ problem }) => `update failed. ${problem}`,
};

const releasePage = (version?: string) => `https://${COMPUTER.sourceAddress}/releases${version ? `/tag/v${version}` : '/latest'}`;
const open = (url: string) => {
  Linking.openURL(url).catch(() => {});
};

/** Updating Axiboard on the computer: the version there, the new one, download and restart to install. */
export function AppUpdateSection() {
  const online = useConnection((s) => s.status.state === 'online');
  const current = useConnection((s) => (s.status.state === 'online' ? s.status.hello.appVersion : null));
  const supported = useCapability('updater-install');
  const { data } = useQuery({ queryKey: ['updater-state'], queryFn: () => request('updater-state'), enabled: online && supported, refetchInterval: READ_EVERY_MS });
  const [error, setError] = useState<string | null>(null);
  if (!supported || !data) return null;

  const send = (run: () => Promise<unknown>) => {
    setError(null);
    run()
      .catch((err: unknown) => setError(err instanceof Error ? err.message : String(err)))
      .finally(() => {
        void queryClient.invalidateQueries({ queryKey: ['updater-state'] });
      });
  };
  const restart = () =>
    Alert.alert('Restart to update?', 'Axiboard on the computer closes and opens again: the connection drops and comes back. Sessions that run inside Axiboard stop with it; those herdr-core keeps go on. With unsaved text there, the computer asks first.', [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Restart', style: 'destructive', onPress: () => send(() => request('updater-install', [true])) },
    ]);

  const words = data.mode === 'off' ? 'this copy does not update itself' : WORDS[data.phase](data);
  const notes = data.phase === 'available' || data.phase === 'ready' ? releasePage(data.version) : null;
  return (
    <Section title="Updates">
      <Text style={styles.version} accessibilityLiveRegion="polite">{`v${current ?? '?'}${words ? ` — ${words}` : ''}`}</Text>
      {data.mode === 'manual' ? <Hint>This copy cannot install it: get it from the download page on the computer.</Hint> : null}
      <View style={styles.actions}>
        {data.mode === 'auto' && ['idle', 'current', 'failed'].includes(data.phase) ? <FactoryButton label="Check for Updates" onPress={() => send(() => request('updater-check'))} /> : null}
        {data.mode === 'auto' && data.phase === 'available' ? <FactoryButton label="Download" onPress={() => send(() => request('updater-download', [], { timeoutMs: DOWNLOAD_TIMEOUT_MS }))} /> : null}
        {data.phase === 'ready' ? <FactoryButton label="Restart to Update" onPress={restart} /> : null}
      </View>
      {notes ? (
        <Text style={formStyles.link} onPress={() => open(notes)} accessibilityRole="link">
          Release notes
        </Text>
      ) : null}
      {data.phase === 'failed' || data.mode !== 'auto' ? (
        <Text style={formStyles.link} onPress={() => open(releasePage())} accessibilityRole="link">
          Download page
        </Text>
      ) : null}
      <ErrorText>{error}</ErrorText>
    </Section>
  );
}

const styles = StyleSheet.create({
  version: { color: colors.text, fontSize: 15 },
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm, marginTop: spacing.sm },
});
