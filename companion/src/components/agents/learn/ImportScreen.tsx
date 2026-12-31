// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The desktop's "Import an agent or a subagent…" dialog: choose it, read what will be made, then make it. It waits for
// the user's approval, unless it is a complete export that the user asks to have back as it was.

import { router } from 'expo-router';
import { useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { AGENT_CLI_LABELS } from '@/agents/model';
import { ErrorText, formStyles, Hint, PrimaryButton, SwitchRow } from '@/components/form';
import { useConnection } from '@/store/connection';
import { importedRunsWith, PACKAGE_WORDS } from '@axiboard/shared/agents-learn-package';
import type { AgentImportPreview } from '@axiboard/shared/remote/dto-agents-package';
import { colors, spacing } from '@/theme';
import { ImportSources } from './ImportSources';
import { LearnPage, QuietButton } from './LearnPage';
import { PackageFiles, PackageLines } from './PackageParts';
import { useImport } from './useImport';

function Preview({ preview, asItWas, onAsItWas }: { preview: AgentImportPreview; asItWas: boolean; onAsItWas: (asItWas: boolean) => void }) {
  return (
    <>
      <Text style={formStyles.title}>{preview.name}</Text>
      <Text style={styles.role}>{preview.role}</Text>
      <Hint>{importedRunsWith(AGENT_CLI_LABELS[preview.cli], preview)}</Hint>
      <PackageLines title={PACKAGE_WORDS.warnings} lines={preview.warnings} isWarning />
      <PackageLines title={PACKAGE_WORDS.notes} lines={preview.notes} />
      <PackageFiles files={preview.files} />
      {/* Only a complete export can come back as it was; turning it on is the yes to all that is shown. */}
      {preview.isWhole ? <SwitchRow label={PACKAGE_WORDS.asItWas} help={PACKAGE_WORDS.asItWasNote} value={asItWas} onChange={onAsItWas} /> : null}
      {asItWas ? null : <Hint>{PACKAGE_WORDS.arrives}</Hint>}
    </>
  );
}

export function ImportScreen() {
  const reader = useImport();
  const online = useConnection((s) => s.status.state === 'online');
  const { preview } = reader;
  const [asItWas, setAsItWas] = useState(false);
  const back = () => {
    setAsItWas(false);
    reader.back();
  };
  const make = async (token: string) => {
    const id = await reader.make(token, asItWas);
    if (id) router.replace({ pathname: '/agents/[id]', params: { id, tab: 'overview' } });
  };
  return (
    <LearnPage title={PACKAGE_WORDS.importTitle} needs="read-agent-import">
      {/* The sources stay mounted, so that what was typed and chosen is there after "Choose another". */}
      <Sources hidden={!!preview} reader={reader} />
      {preview ? (
        <>
          <Preview preview={preview} asItWas={asItWas} onAsItWas={setAsItWas} />
          <ErrorText>{reader.error}</ErrorText>
          <PrimaryButton label={PACKAGE_WORDS.importButton} busy={reader.busy} disabled={!online} onPress={() => void make(preview.token)} />
          <QuietButton label={PACKAGE_WORDS.another} disabled={reader.busy} onPress={back} />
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
  role: { color: colors.textDim, fontSize: 14 },
  sources: { gap: spacing.sm },
  hidden: { display: 'none' },
});
