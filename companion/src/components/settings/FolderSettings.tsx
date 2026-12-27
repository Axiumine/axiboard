// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { useState } from 'react';
import { ActivityIndicator, ScrollView, StyleSheet, Text, View } from 'react-native';

import { ErrorText, Field, Hint, Label, SelectRow, SwitchRow, formStyles } from '@/components/form';
import { Section } from '@/components/project/Section';
import { saveFolderSetting, useFolderSettings } from '@/settings/folder';
import { choiceKey, choicesFor, fieldsFor, savedValue, type SettingsField } from '@/settings/model';
import { useGlobalSettings } from '@/settings/queries';
import type { GlobalSettingsInfo } from '@/settings/types';
import { colors, spacing } from '@/theme';

/**
 * A folder's own settings, as the desktop's Folder Settings: the Agents
 * settings a folder may override, each with "Use global default". A change is
 * saved as it is made.
 */
export function FolderSettings({ path }: { path: string }) {
  const folder = useFolderSettings(path);
  const global = useGlobalSettings();
  const failed = folder.error || global.error;
  if (!folder.data || !global.data) {
    return <View style={formStyles.center}>{failed ? <Text style={formStyles.empty}>{(failed as Error).message}</Text> : <ActivityIndicator color={colors.accent} />}</View>;
  }
  const info = global.data;
  const sections = fieldsFor('agents')
    .map(({ section, fields }) => ({ section, fields: fields.filter((f) => f.folder) }))
    .filter((s) => s.fields.length > 0);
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
    </ScrollView>
  );
}

function FolderField({ path, field, own, info }: { path: string; field: SettingsField; own: unknown; info: GlobalSettingsInfo }) {
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  // A text that was refused is drawn again from the stored value.
  const [resets, setResets] = useState(0);
  const inherits = own === undefined || own === null;
  const inherited = savedValue(field, info) ?? field.default;
  const value = inherits ? inherited : own;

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
  // A choice of no value ("Default (none)") is what "Use global default" stores.
  const useGlobal = (on: boolean) => save(on ? null : (inherited ?? choicesFor(field, info).find((c) => c.value !== null)?.value ?? field.default));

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
