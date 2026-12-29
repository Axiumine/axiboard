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
import { request, useCapability, useConnection } from '@/store/connection';
import { colors, spacing } from '@/theme';
import { MANUAL_HINT, RESTART, UPDATE_LABELS, updateActions, updateLine, updatePages, type UpdateAction } from '@axiboard/shared/update-text';

const READ_EVERY_MS = 2000;
/** A download answers only when it ends. */
const DOWNLOAD_TIMEOUT_MS = 30 * 60 * 1000;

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
    Alert.alert(RESTART.title, RESTART.text, [
      { text: 'Cancel', style: 'cancel' },
      { text: RESTART.yes, style: 'destructive', onPress: () => send(() => request('updater-install', [true])) },
    ]);
  const press: Record<UpdateAction, () => void> = {
    check: () => send(() => request('updater-check')),
    download: () => send(() => request('updater-download', [], { timeoutMs: DOWNLOAD_TIMEOUT_MS })),
    install: restart,
  };

  return (
    <Section title="Updates">
      <Text style={styles.version} accessibilityLiveRegion="polite">
        {updateLine(current, data)}
      </Text>
      {data.mode === 'manual' ? <Hint>{MANUAL_HINT}</Hint> : null}
      <View style={styles.actions}>
        {updateActions(data).map((action) => (
          <FactoryButton key={action} label={UPDATE_LABELS[action]} onPress={press[action]} />
        ))}
      </View>
      {updatePages(data).map(({ label, url }) => (
        <Text key={label} style={formStyles.link} onPress={() => open(url)} accessibilityRole="link">
          {label}
        </Text>
      ))}
      <ErrorText>{error}</ErrorText>
    </Section>
  );
}

const styles = StyleSheet.create({
  version: { color: colors.text, fontSize: 15 },
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm, marginTop: spacing.sm },
});
