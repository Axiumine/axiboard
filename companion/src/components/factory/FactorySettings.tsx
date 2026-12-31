// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { ErrorText, Hint, PrimaryButton } from '@/components/form';
import type { FullState } from '@/factory/run-model';
import { saveFactorySettings } from '@/factory/queries';
import { currentForm, editDraft, editFolder, folderOf, saveNotes, saveResultOf, savePatch, savedForm, type SaveResult } from '@/factory/settings-model';
import type { Project } from '@/projects/model';
import { colors, spacing } from '@/theme';
import type { Draft, FolderDraft, Form } from '@axiboard/shared/factory-settings-draft';
import { FactoryProviders } from './FactoryProviders';
import { FactorySettingsConsents } from './FactorySettingsConsents';
import { FactoryAgents } from '@/components/agents/roster/FactoryAgents';
import { FactorySettingsFolder } from './FactorySettingsFolder';
import { FactorySettingsBudgets, FactorySettingsHours, FactorySettingsLimits, FactorySettingsRules, FactorySettingsView } from './FactorySettingsLimits';
import { FactorySettingsModels } from './FactorySettingsModels';
import { FactorySettingsWhere } from './FactorySettingsWhere';

/**
 * The Settings view of the Factory tab: the form of the desktop's settings panel, field by field, in its words. `form` is what the
 * user is editing (kept by the tab, so it survives a change of view); it follows the stored settings for what they did not touch.
 * Save sends only the fields that changed; the computer fits the numbers to its limits, and the notes under Save say which.
 */
export function FactorySettings({ project, state, form: held, onForm }: { project: Project; state: FullState; form: Form | null; onForm: (form: Form | null) => void }) {
  const { settings } = state;
  const views = state.folders ?? [];
  const folders = views.map((view) => view.path);
  const form = currentForm(held, settings, folders, views);
  const [result, setResult] = useState<SaveResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const change = (patch: Partial<Draft>) => {
    setResult(null);
    onForm(editDraft(form, patch));
  };
  const viewOf = (folder: string) => views.find((view) => view.path === folder);
  const save = async () => {
    const patch = savePatch(form, settings);
    setBusy(true);
    setError(null);
    try {
      const answer = await saveFactorySettings(project.id, patch);
      if ('settings' in answer) {
        onForm(savedForm(answer.settings, folders, views));
        setResult(saveResultOf(patch, form.draft, answer.settings, settings));
      }
    } catch (err: any) {
      setResult(null);
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <View style={styles.page}>
      <FactorySettingsWhere draft={form.draft} folders={folders} automatic={settings.defaultFolder === undefined ? (state.defaultFolder ?? null) : null} onChange={change} />
      {folders.map((folder) => (
        <FactorySettingsFolder key={folder} projectId={project.id} folder={folder} draft={folderOf(form, settings, folder, viewOf(folder))} view={viewOf(folder)} onChange={(patch: Partial<FolderDraft>) => onForm(editFolder(form, settings, folder, viewOf(folder), patch))} />
      ))}
      <FactorySettingsLimits draft={form.draft} onChange={change} />
      {/* An older desktop has no rules, and would refuse them in a save. */}
      {settings.rules === undefined ? null : <FactorySettingsRules draft={form.draft} onChange={change} />}
      <FactorySettingsHours draft={form.draft} onChange={change} />
      <FactorySettingsView draft={form.draft} onChange={change} />
      <FactoryProviders project={project} settings={settings} providers={state.providers} quota={state.providerQuota} />
      <FactorySettingsModels draft={form.draft} settings={settings} providers={state.providers} onChange={change} />
      <FactorySettingsBudgets draft={form.draft} onChange={change} />
      <PrimaryButton
        label="Save"
        busy={busy}
        onPress={() => {
          void save();
        }}
      />
      {result ? <SaveNotes notes={saveNotes(result)} /> : null}
      <ErrorText>{error}</ErrorText>
      <FactorySettingsConsents project={project} settings={settings} />
      <FactoryAgents projectId={project.id} />
    </View>
  );
}

/** Under Save: that it saved, what it fitted to the limits and what it left as it was because it was blank. */
function SaveNotes({ notes }: { notes: readonly string[] }) {
  const [saved, ...rest] = notes;
  return (
    <View style={styles.notes} accessibilityLiveRegion="polite">
      <Text style={styles.saved}>{saved}</Text>
      {rest.map((note) => (
        <Hint key={note}>{note}</Hint>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  page: { paddingHorizontal: spacing.lg, paddingBottom: spacing.xl },
  notes: { marginTop: spacing.sm, gap: 2 },
  saved: { color: colors.running, fontSize: 13 },
});
