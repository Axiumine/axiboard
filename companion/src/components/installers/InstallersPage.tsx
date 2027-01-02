// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The page of Settings › Installers: the entries of the list (new ones, changes, deletions), the install prompt, and the user's own entries
// as a file. Installing is the Installers tab of a session's commands.
import { useState } from 'react';
import { Alert, ScrollView, StyleSheet, Text, View } from 'react-native';

import { installerAction, useInstallers } from '@/catalog/installers';
import { EntryForm } from '@/components/installers/EntryForm';
import { KButton, KError, KLoading, kstyles } from '@/components/knowledge/parts';
import { VoiceInput } from '@/components/voice-field/VoiceInput';
import { exportInstallers, importInstallers } from '@/installers/list-files';
import { useCapability } from '@/store/connection';
import { colors, spacing } from '@/theme';
import { RESTORE_QUESTION, categoriesOf, deleteQuestion, filterInstallers } from '@axiboard/shared/installers-text';
import type { DeviceInstaller, DeviceInstallers } from '@axiboard/shared/remote/dto-installers';

const said = (err: unknown) => (err instanceof Error ? err.message : String(err));

/** Settings › Installers: a page of its own on a phone, a page of the index on a computer. */
export function InstallersPage() {
  const can = useCapability('save-installer');
  const list = useInstallers();
  const data = can ? list.data : undefined;
  if (data) return <Page data={data} />;
  return <View style={kstyles.page}>{!can ? <Text style={kstyles.help}>Update Axiboard on the computer to change installers from here.</Text> : list.error ? <KError error={list.error} /> : <KLoading text="Loading installers…" />}</View>;
}

function Page({ data }: { data: DeviceInstallers }) {
  const [query, setQuery] = useState('');
  // The entry being written: null is a new one, undefined none.
  const [editing, setEditing] = useState<DeviceInstaller | null | undefined>(undefined);
  if (editing !== undefined)
    return (
      <ScrollView style={styles.fill} contentContainerStyle={kstyles.page} keyboardShouldPersistTaps="handled">
        <EntryForm entry={editing} categories={categoriesOf(data.installers)} onDone={() => setEditing(undefined)} />
      </ScrollView>
    );
  return (
    <ScrollView style={styles.fill} contentContainerStyle={kstyles.page} keyboardShouldPersistTaps="handled">
      <Prompt data={data} />
      <ListFile data={data} />
      <View style={styles.buttons}>
        <KButton label="Add installer" primary onPress={() => setEditing(null)} />
      </View>
      <VoiceInput disableFullscreenUI style={kstyles.input} value={query} onChangeText={setQuery} placeholder="Search installers" placeholderTextColor={colors.textFaint} autoCapitalize="none" autoCorrect={false} accessibilityLabel="Search installers" />
      {filterInstallers(data.installers, query, '').map((entry) => (
        <Row key={entry.id} entry={entry} onEdit={() => setEditing(entry)} />
      ))}
    </ScrollView>
  );
}

function Row({ entry, onEdit }: { entry: DeviceInstaller; onEdit: () => void }) {
  const remove = () => {
    const { title, text, yes } = deleteQuestion(entry);
    const run = () => installerAction('delete-installer', [entry.id]).catch((err) => Alert.alert('Not deleted', said(err)));
    Alert.alert(title, text, [
      { text: 'Cancel', style: 'cancel' },
      { text: yes, style: 'destructive', onPress: run },
    ]);
  };
  return (
    <View style={styles.entry}>
      <Text style={styles.name}>
        {entry.name} <Text style={kstyles.help}>{entry.owner}</Text>
      </Text>
      <Text style={kstyles.help} numberOfLines={2}>
        {entry.description}
      </Text>
      <View style={styles.buttons}>
        <KButton label="Edit" onPress={onEdit} />
        <KButton label="Delete" danger onPress={remove} />
      </View>
    </View>
  );
}

/** What the agent is asked for every entry; an empty draft is not yet one, and the default comes back with Reset. */
function Prompt({ data }: { data: DeviceInstallers }) {
  const [draft, setDraft] = useState<string | null>(null);
  const own = data.settings.template ?? null;
  const save = (template: string | null) => {
    installerAction('set-installer-settings', [{ template }]).then(
      () => setDraft(null),
      (err) => Alert.alert('Not saved', said(err)),
    );
  };
  return (
    <View style={styles.entry}>
      <Text style={styles.name} accessibilityRole="header">
        Install prompt
      </Text>
      <Text style={kstyles.help}>{`What the agent is asked, the same for every entry. ${own === null ? 'The default one.' : 'Yours.'}`}</Text>
      {draft === null ? (
        <View style={styles.buttons}>
          <KButton label="Edit install prompt" onPress={() => setDraft(own ?? data.defaultTemplate ?? '')} />
          {own === null ? null : <KButton label="Reset to default" onPress={() => save(null)} />}
        </View>
      ) : (
        <>
          <VoiceInput disableFullscreenUI style={[kstyles.input, styles.prompt]} value={draft} onChangeText={setDraft} multiline autoCapitalize="none" autoCorrect={false} accessibilityLabel="Install prompt" />
          <View style={styles.buttons}>
            <KButton label="Save" primary disabled={!draft.trim()} onPress={() => save(draft === data.defaultTemplate ? null : draft)} />
            <KButton label="Cancel" onPress={() => setDraft(null)} />
          </View>
        </>
      )}
    </View>
  );
}

function ListFile({ data }: { data: DeviceInstallers }) {
  const [words, setWords] = useState('');
  const own = data.installers.filter((entry) => entry.origin === 'own').length;
  const run = (work: () => Promise<string>) => {
    work().then(setWords, (err) => setWords(said(err)));
  };
  const restore = () => {
    const { title, text, yes } = RESTORE_QUESTION;
    const put = () => installerAction('restore-default-installers', []).catch((err) => Alert.alert('Not restored', said(err)));
    Alert.alert(title, text, [
      { text: 'Cancel', style: 'cancel' },
      { text: yes, onPress: put },
    ]);
  };
  return (
    <View style={styles.entry}>
      <Text style={styles.name} accessibilityRole="header">
        Your installers
      </Text>
      <Text style={kstyles.help}>{`You have ${own} of your own.`}</Text>
      <View style={styles.buttons}>
        <KButton label="Import…" onPress={() => run(importInstallers)} />
        <KButton label="Export…" disabled={!own} onPress={() => run(exportInstallers)} />
        {data.changedDefaults ? <KButton label="Restore defaults" onPress={restore} /> : null}
      </View>
      {words ? (
        <Text style={kstyles.help} accessibilityLiveRegion="polite">
          {words}
        </Text>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1, backgroundColor: colors.background },
  entry: { gap: spacing.xs, paddingVertical: spacing.sm, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.border },
  name: { color: colors.text, fontSize: 15, fontWeight: '600' },
  prompt: { minHeight: 200, textAlignVertical: 'top' },
  buttons: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
});
