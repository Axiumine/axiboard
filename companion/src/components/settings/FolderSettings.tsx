// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { router } from 'expo-router';
import { useState } from 'react';
import { ActivityIndicator, ScrollView, StyleSheet, Text, View } from 'react-native';

import { ErrorText, Field, Hint, Label, SelectRow, SwitchRow, formStyles } from '@/components/form';
import { Section, SectionLink } from '@/components/project/Section';
import { askToHide } from '@/sessions/folders';
import { shortProjectPath } from '@/sessions/model';
import { saveFolderSetting, useFolderSettings } from '@/settings/folder';
import { useGlobalSettings } from '@/settings/queries';
import type { GlobalSettingsInfo } from '@/settings/types';
import { useCapability } from '@/store/connection';
import { colors, spacing } from '@/theme';
import { choiceKey, choicesFor, folderField, folderFields, type SettingsField } from '@axiboard/shared/settings-fields';

/**
 * A folder's own settings, as the desktop's Folder Settings: the CLIs
 * settings a folder may override, each with "Use global default". A change is
 * saved as it is made. At the end, the folder is hidden from the lists.
 */
export function FolderSettings({ path }: { path: string }) {
  const folder = useFolderSettings(path);
  const global = useGlobalSettings();
  const canHide = useCapability('remove-project');
  const failed = folder.error || global.error;
  if (!folder.data || !global.data) {
    return <View style={formStyles.center}>{failed ? <Text style={formStyles.empty}>{(failed as Error).message}</Text> : <ActivityIndicator color={colors.accent} />}</View>;
  }
  const info = global.data;
  const sections = folderFields();
  return (
    <ScrollView style={formStyles.screen} contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled" automaticallyAdjustKeyboardInsets>
      <Hint mono>{path}</Hint>
      {sections.map(({ section, fields }) => (
        <Section key={section} title={section}>
          {fields.map((field) => (
            <FolderField key={field.key} path={path} field={field} own={folder.data[field.key]} info={info} />
          ))}
        </Section>
      ))}
      {canHide ? (
        <Section title="This folder">
          <Hint>Hidden, it leaves the lists of sessions. Add it again to have it back: New session, Choose a folder…</Hint>
          <SectionLink label="Hide this folder…" onPress={() => askToHide({ folder: path, title: `Hide “${shortProjectPath(path)}” from the lists?`, text: 'Your session files are not deleted.', after: () => router.back() })} />
        </Section>
      ) : null}
    </ScrollView>
  );
}

function FolderField({ path, field, own, info }: { path: string; field: SettingsField; own: unknown; info: GlobalSettingsInfo }) {
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  // A text that was refused is drawn again from the stored value.
  const [resets, setResets] = useState(0);
  const { inherits, value, override } = folderField(field, own, info);

  const save = (next: unknown) => {
    setBusy(true);
    setError(null);
    saveFolderSetting(path, field.key, next)
      .catch((err: unknown) => {
        setError(err instanceof Error ? err.message : String(err));
        setResets((n) => n + 1);
      })
      .finally(() => setBusy(false));
  };
  const useGlobal = (on: boolean) => save(on ? null : override);

  return (
    <View style={styles.field}>
      {field.kind === 'bool' ? (
        <SwitchRow label={field.label} help={field.help} value={!!value} disabled={inherits || busy} onChange={save} />
      ) : (
        <>
          <Label>{field.label}</Label>
          <Hint>{field.help}</Hint>
          {field.kind === 'choice' ? (
            inherits ? (
              <Text style={styles.inherited}>{choicesFor(field, info).find((c) => c.key === choiceKey(value))?.label || 'Default'}</Text>
            ) : (
              <SelectRow title={field.label} choices={choicesFor(field, info).filter((c) => c.value !== null)} selected={choiceKey(value)} onSelect={save} />
            )
          ) : (
            <Field
              key={`${String(value ?? '')}:${resets}`}
              defaultValue={String(value ?? '')}
              editable={!inherits && !busy}
              maxLength={field.maxLength}
              onEndEditing={(e) => {
                const text = e.nativeEvent.text.trim();
                if (!inherits && text !== String(value ?? '')) save(text);
              }}
              returnKeyType="done"
              mono
              accessibilityLabel={field.label}
              style={inherits && styles.dimmed}
            />
          )}
        </>
      )}
      <SwitchRow label="Use global default" value={inherits} disabled={busy} onChange={useGlobal} />
      <ErrorText>{error}</ErrorText>
    </View>
  );
}

const styles = StyleSheet.create({
  content: { paddingBottom: 48, paddingTop: spacing.md, paddingHorizontal: spacing.xs },
  field: { paddingVertical: spacing.sm, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.border },
  inherited: { color: colors.textFaint, fontSize: 15, paddingVertical: spacing.sm },
  dimmed: { opacity: 0.5 },
});
