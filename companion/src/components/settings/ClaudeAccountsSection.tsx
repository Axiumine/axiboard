// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { useQuery } from '@tanstack/react-query';
import { router } from 'expo-router';
import { useState } from 'react';
import { Alert, StyleSheet, Text, View } from 'react-native';

import { FactoryButton } from '@/components/factory/FactoryButton';
import { ErrorText, Field, Hint } from '@/components/form';
import { Section } from '@/components/project/Section';
import { act } from '@/projects/queries';
import { queryClient } from '@/remote/query';
import { request, useCapability, useConnection } from '@/store/connection';
import { colors, spacing } from '@/theme';
import type { ClaudeAccount } from '@axiboard/shared/remote/dto';

type Added = { ok: boolean; id?: string; error?: string; confirm?: string };

const refresh = () => queryClient.invalidateQueries({ queryKey: ['claude-accounts'] });
const messageOf = (err: unknown) => (err instanceof Error ? err.message : String(err));
/** The sign-in happens in a session of the computer: a new one with this account, opened here. */
const signIn = (account: string) => router.push({ pathname: '/new', params: { runtime: 'claude', account } });

/** Settings › Claude accounts of the desktop: a folder each, added by its path or forgotten. */
export function ClaudeAccountsSection() {
  const online = useConnection((s) => s.status.state === 'online');
  const supported = useCapability('add-claude-folder');
  const { data } = useQuery({ queryKey: ['claude-accounts'], queryFn: () => request('get-claude-accounts'), enabled: online && supported });
  const [folder, setFolder] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  if (!supported) return null;

  const run = (action: () => Promise<void>) => {
    setBusy(true);
    setError(null);
    action()
      .catch((err) => setError(messageOf(err)))
      .finally(() => {
        setBusy(false);
        void refresh();
      });
  };

  const add = async (confirmed: boolean): Promise<void> => {
    const result = await act<Added>('add-claude-folder', [folder.trim(), confirmed]);
    if (result.confirm) {
      Alert.alert('Use this folder?', result.confirm, [
        { text: 'Cancel', style: 'cancel' },
        { text: 'Use it', onPress: () => run(() => add(true)) },
      ]);
      return;
    }
    if (!result.ok) throw new Error(result.error || 'The folder could not be added.');
    setFolder('');
  };

  const forget = (account: ClaudeAccount) =>
    Alert.alert(`Forget ${account.label}?`, 'Axiboard stops using this folder and its conversations leave the lists. Its files stay on the computer.', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Forget',
        style: 'destructive',
        onPress: () =>
          run(async () => {
            const result = await act<Added>('forget-claude-folder', [account.id]);
            if (!result.ok) throw new Error(result.error || 'The folder could not be forgotten.');
          }),
      },
    ]);

  return (
    <Section title="Claude accounts">
      <Hint>Claude Code keeps one account in each folder (CLAUDE_CONFIG_DIR). In a new folder it asks you to sign in, in a session on the computer.</Hint>
      {data?.accounts.map((account) => (
        <View key={account.id} style={styles.row}>
          <View style={styles.name}>
            <Text style={styles.label} numberOfLines={2}>
              {account.label}
            </Text>
            {account.signedIn ? null : <Text style={styles.note}>not signed in</Text>}
          </View>
          {account.signedIn ? null : <FactoryButton label="Sign in" accessibilityLabel={`Sign in ${account.label}`} onPress={() => signIn(account.id)} />}
          {account.id === 'default' ? null : <FactoryButton label="Forget" accessibilityLabel={`Forget ${account.label}`} danger disabled={busy} onPress={() => forget(account)} />}
        </View>
      ))}
      <View style={styles.row}>
        <View style={styles.name}>
          <Field value={folder} onChangeText={setFolder} placeholder="~/.claude-work" mono accessibilityLabel="Claude folder" />
        </View>
        <FactoryButton label="Add" disabled={busy || !folder.trim()} onPress={() => run(() => add(false))} />
      </View>
      <ErrorText>{error}</ErrorText>
    </Section>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, marginTop: spacing.sm },
  name: { flex: 1, minWidth: 0 },
  label: { color: colors.text, fontSize: 15 },
  note: { color: colors.textFaint, fontSize: 12 },
});
