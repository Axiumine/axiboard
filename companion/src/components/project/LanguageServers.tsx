// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { useQuery } from '@tanstack/react-query';
import * as Clipboard from 'expo-clipboard';
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { FactoryButton } from '@/components/factory/FactoryButton';
import { ErrorText, Hint, SwitchRow } from '@/components/form';
import { Section, SectionLink } from '@/components/project/Section';
import { act } from '@/projects/queries';
import { queryClient } from '@/remote/query';
import { request, useCapability, useConnection } from '@/store/connection';
import { spacing } from '@/theme';
import { APP_OFF, LOOKING, NONE_FOUND, serverHelp, splitServers } from '@axiboard/shared/language-servers-model';
import type { LanguageServerDto, LanguageServersAnswer } from '@axiboard/shared/remote/dto-lsp';

/** The first look walks the project's folders: longer than a read takes. */
const DETECT_TIMEOUT_MS = 60_000;

const messageOf = (err: unknown) => (err instanceof Error ? err.message : String(err));

/** The Language servers section of a project's Settings, as on the desktop. */
export function LanguageServers({ projectId }: { projectId: string }) {
  const online = useConnection((s) => s.status.state === 'online');
  const supported = useCapability('lsp-project-servers');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [others, setOthers] = useState(false);
  const wanted = online && supported;
  const appSwitch = useQuery({ queryKey: ['language-servers-on'], queryFn: () => request('get-language-servers'), enabled: wanted });
  const key = ['project-language-servers', projectId];
  const servers = useQuery({ queryKey: key, queryFn: () => request('lsp-project-servers', [projectId], { timeoutMs: DETECT_TIMEOUT_MS }), enabled: wanted });
  if (!supported) return null;

  const run = (action: () => Promise<{ error?: string } | unknown>) => {
    setBusy(true);
    setError(null);
    action()
      .then((answer) => {
        const failed = (answer as { error?: string } | null)?.error;
        if (failed) setError(failed);
      })
      .catch((err) => setError(messageOf(err)))
      .finally(async () => {
        await Promise.all([queryClient.invalidateQueries({ queryKey: key }), queryClient.invalidateQueries({ queryKey: ['language-servers-on'] })]);
        setBusy(false);
      });
  };

  const answer: LanguageServersAnswer | undefined = servers.data;
  const rows = Array.isArray(answer) ? answer : [];
  const { found, rest } = splitServers(rows);
  const failed = servers.error ? messageOf(servers.error) : answer && !Array.isArray(answer) ? answer.error : null;

  const row = (r: LanguageServerDto) => (
    <View key={r.id}>
      <SwitchRow label={r.label} help={serverHelp(r)} value={r.enabled} disabled={busy} onChange={(on) => run(() => act('set-project-lsp-server', [projectId, r.id, on]))} />
      {r.installed ? null : (
        <View style={styles.action}>
          <FactoryButton
            label="Copy install command"
            accessibilityLabel={`Copy install command, ${r.label}`}
            onPress={() => {
              Clipboard.setStringAsync(r.install).catch(() => {});
            }}
          />
        </View>
      )}
    </View>
  );

  return (
    <Section title="Language servers" action="Detect again" onAction={() => run(() => act('lsp-detect', [projectId], { timeoutMs: DETECT_TIMEOUT_MS }))}>
      {appSwitch.data === false ? (
        <>
          <Hint>{APP_OFF}</Hint>
          <View style={styles.action}>
            <FactoryButton label="Switch On" disabled={busy} onPress={() => run(() => act('set-language-servers', [true]))} />
          </View>
        </>
      ) : null}
      {!answer && !failed ? <Hint>{LOOKING}</Hint> : null}
      {found.map(row)}
      {Array.isArray(answer) && !found.length ? <Hint>{NONE_FOUND}</Hint> : null}
      {rest.length ? <SectionLink label={`${others ? 'Hide' : 'Show'} other languages (${rest.length})`} onPress={() => setOthers(!others)} /> : null}
      {others ? rest.map(row) : null}
      <ErrorText>{error || failed}</ErrorText>
    </Section>
  );
}

const styles = StyleSheet.create({
  action: { flexDirection: 'row', marginTop: spacing.sm },
});
