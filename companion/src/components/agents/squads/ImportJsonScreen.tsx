// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Import of agents and squads from a JSON file of this device or from a pasted text: read it, look at what it brings, then
// import what was shown.
import { router } from 'expo-router';
import { useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { useAgentRequest } from '@/agents/api';
import { useOneAtATime } from '@/agents/roster/useAgentCommands';
import { FILE_TIMEOUT, pickAgentsText } from '@/agents/squads/files';
import { LearnPage, QuietButton } from '@/components/agents/learn/LearnPage';
import { PackageFiles, PackageLines } from '@/components/agents/learn/PackageParts';
import { ErrorText, Field, Hint, Label, PrimaryButton, formStyles } from '@/components/form';
import { colors, spacing } from '@/theme';
import { SQUADS_WORDS, importChanges, importItemLine, importSummary, importedAgentsText } from '@axiboard/shared/agents-squads-text';
import type { AgentsImportItem, AgentsImportPreview } from '@axiboard/shared/remote/dto-agents-squads';

function useJsonImport() {
  const [preview, setPreview] = useState<AgentsImportPreview | null>(null);
  const [unread, setUnread] = useState('');
  const [done, setDone] = useState('');
  const { run, busy, error, clear } = useAgentRequest();
  const once = useOneAtATime();
  const read = (from: () => Promise<string | null>) =>
    once(async () => {
      setUnread('');
      const text = await from().catch((err: Error) => {
        setUnread(err.message);
        return null;
      });
      if (text !== null) setPreview(await run('read-agents-file', [text], FILE_TIMEOUT));
    });
  const make = (token: string) =>
    once(async () => {
      const made = await run('import-agents-file', [token], FILE_TIMEOUT);
      if (made) setDone(importedAgentsText(made));
    });
  const back = () => {
    clear();
    setPreview(null);
  };
  return { preview, done, busy, error: unread || error, read, make, back };
}

export function ImportJsonScreen() {
  const { preview, done, busy, error, read, make, back } = useJsonImport();
  // It stays after "Choose another".
  const [text, setText] = useState('');
  return (
    <LearnPage title={SQUADS_WORDS.importTitle} needs="read-agents-file">
      {done ? (
        <>
          <Text style={formStyles.title} accessibilityLiveRegion="polite">
            {done}
          </Text>
          <QuietButton label="Close" onPress={() => router.back()} />
        </>
      ) : preview ? (
        <>
          <Preview preview={preview} />
          <ErrorText>{error}</ErrorText>
          <PrimaryButton label="Import" busy={busy} disabled={!importChanges(preview).length} onPress={() => make(preview.token)} />
          <QuietButton label={SQUADS_WORDS.another} disabled={busy} onPress={back} />
        </>
      ) : (
        <>
          <QuietButton label={SQUADS_WORDS.chooseFile} disabled={busy} onPress={() => read(pickAgentsText)} />
          <Label>{SQUADS_WORDS.paste}</Label>
          <Field value={text} onChangeText={setText} multiline mono style={styles.paste} accessibilityLabel={SQUADS_WORDS.paste} />
          <ErrorText>{error}</ErrorText>
          <PrimaryButton label={SQUADS_WORDS.read} busy={busy} disabled={!text.trim()} onPress={() => read(() => Promise.resolve(text))} />
        </>
      )}
    </LearnPage>
  );
}

function Preview({ preview }: { preview: AgentsImportPreview }) {
  const changes = importChanges(preview);
  return (
    <>
      <Text style={formStyles.title}>{importSummary(preview)}</Text>
      <PackageLines title="Not imported" lines={preview.wrong.map(({ name, reason }) => `${name}: ${reason}`)} isWarning />
      {changes.map((item) => (
        <Change key={`${item.what}:${item.id}`} item={item} />
      ))}
      {changes.some(({ what, status }) => what === 'agent' && status === 'new') ? <Hint>{SQUADS_WORDS.arrives}</Hint> : null}
    </>
  );
}

function Change({ item }: { item: AgentsImportItem }) {
  return (
    <View style={styles.item}>
      <Text style={styles.name}>{item.name}</Text>
      <Hint>{importItemLine(item)}</Hint>
      <PackageLines title="Look at" lines={item.warnings} isWarning />
      <PackageLines title="What happens" lines={item.notes} />
      <PackageFiles files={item.files} />
    </View>
  );
}

const styles = StyleSheet.create({
  paste: { minHeight: 160, maxHeight: 320 },
  item: { paddingTop: spacing.md, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.border },
  name: { color: colors.text, fontSize: 15, fontWeight: '600' },
});
