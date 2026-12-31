// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The desktop's "Import an agent or a subagent…" dialog: choose it, read what will be made, then make it. It waits for
// the user's approval.

import { router } from 'expo-router';
import { StyleSheet, Text, View } from 'react-native';

import { AGENT_CLI_LABELS } from '@/agents/model';
import { ErrorText, formStyles, Hint, PrimaryButton } from '@/components/form';
import { useConnection } from '@/store/connection';
import { importedRunsWith, PACKAGE_WORDS } from '@axiboard/shared/agents-learn-package';
import type { AgentImportPreview } from '@axiboard/shared/remote/dto-agents-package';
import { colors, spacing } from '@/theme';
import { ImportSources } from './ImportSources';
import { LearnPage, QuietButton } from './LearnPage';
import { PackageFiles, PackageLines } from './PackageParts';
import { useImport } from './useImport';

function Preview({ preview }: { preview: AgentImportPreview }) {
  return (
    <>
      <Text style={formStyles.title}>{preview.name}</Text>
      <Text style={styles.role}>{preview.role}</Text>
      <Hint>{importedRunsWith(AGENT_CLI_LABELS[preview.cli], preview)}</Hint>
      <PackageLines title={PACKAGE_WORDS.warnings} lines={preview.warnings} isWarning />
      <PackageLines title={PACKAGE_WORDS.notes} lines={preview.notes} />
      <PackageFiles files={preview.files} />
      <Hint>{PACKAGE_WORDS.arrives}</Hint>
    </>
  );
}

export function ImportScreen() {
  const reader = useImport();
  const online = useConnection((s) => s.status.state === 'online');
  const { preview } = reader;
  const make = async (token: string) => {
    const id = await reader.make(token);
    if (id) router.replace({ pathname: '/agents/[id]', params: { id, tab: 'overview' } });
  };
  return (
    <LearnPage title={PACKAGE_WORDS.importTitle} needs="read-agent-import">
      {/* The sources stay mounted, so that what was typed and chosen is there after "Choose another". */}
      <Sources hidden={!!preview} reader={reader} />
      {preview ? (
        <>
          <Preview preview={preview} />
          <ErrorText>{reader.error}</ErrorText>
          <PrimaryButton label={PACKAGE_WORDS.importButton} busy={reader.busy} disabled={!online} onPress={() => void make(preview.token)} />
          <QuietButton label={PACKAGE_WORDS.another} disabled={reader.busy} onPress={reader.back} />
        </>
      ) : null}
      <QuietButton label="Cancel" onPress={() => router.back()} />
    </LearnPage>
  );
}

function Sources({ hidden, reader }: { hidden: boolean; reader: ReturnType<typeof useImport> }) {
  return (
    <View style={hidden ? styles.hidden : styles.sources}>
      <ImportSources reader={reader} />
    </View>
  );
}

const styles = StyleSheet.create({
  role: { color: colors.textDim, fontSize: 15 },
  sources: { gap: spacing.sm },
  hidden: { display: 'none' },
});
