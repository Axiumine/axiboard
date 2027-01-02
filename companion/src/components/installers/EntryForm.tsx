// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { installerAction } from '@/catalog/installers';
import { Chips } from '@/components/form';
import { KButton, kstyles } from '@/components/knowledge/parts';
import { VoiceInput } from '@/components/voice-field/VoiceInput';
import { colors, spacing } from '@/theme';
import type { DeviceInstaller } from '@axiboard/shared/remote/dto-installers';

/** One of the list's entries written or changed: its link, what it is and its category. The computer checks them. */
export function EntryForm({ entry, categories, onDone }: { entry: DeviceInstaller | null; categories: string[]; onDone: () => void }) {
  const [url, setUrl] = useState(entry?.url ?? '');
  const [description, setDescription] = useState(entry?.description ?? '');
  const [category, setCategory] = useState(entry?.category ?? '');
  const [error, setError] = useState('');
  const save = () => {
    installerAction('save-installer', [entry?.id ?? null, { url: url.trim(), description, category }]).then(onDone, (err: unknown) => setError(err instanceof Error ? err.message : String(err)));
  };
  const field = { disableFullscreenUI: true, placeholderTextColor: colors.textFaint };
  return (
    <View style={styles.form}>
      <Text style={styles.title} accessibilityRole="header">
        {entry ? `Edit ${entry.name}` : 'Add an installer'}
      </Text>
      <VoiceInput {...field} style={kstyles.input} value={url} onChangeText={setUrl} placeholder="https://github.com/owner/repository" autoCapitalize="none" autoCorrect={false} keyboardType="url" accessibilityLabel="Link" />
      <VoiceInput {...field} style={[kstyles.input, styles.long]} value={description} onChangeText={setDescription} placeholder="What it is and what it needs. The agent reads it too." multiline accessibilityLabel="Description" />
      <VoiceInput {...field} style={kstyles.input} value={category} onChangeText={setCategory} placeholder="Category" accessibilityLabel="Category" />
      <Chips items={categories.map((c) => ({ key: c, label: c }))} selected={category} onSelect={setCategory} />
      {error ? (
        <Text style={styles.error} accessibilityRole="alert">
          {error}
        </Text>
      ) : null}
      <View style={styles.buttons}>
        <KButton label={entry ? 'Save' : 'Add'} primary onPress={save} />
        <KButton label="Cancel" onPress={onDone} />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  form: { gap: spacing.sm, paddingVertical: spacing.sm },
  title: { color: colors.text, fontSize: 15, fontWeight: '600' },
  long: { minHeight: 96, textAlignVertical: 'top' },
  error: { color: colors.danger, fontSize: 13 },
  buttons: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
});
