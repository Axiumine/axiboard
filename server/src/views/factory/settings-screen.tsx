// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The settings of a project's factory, saved as the desktop saves them: only what was changed.
import { KEY_TEXT, savedText } from '@axiboard/shared/factory-provider-text';
import { providersView } from '@axiboard/shared/factory-providers-view';
import type { FullState } from '@axiboard/shared/factory-run-view';
import { currentForm, saveNotes, savePatch, savedForm, saveResultOf } from '@axiboard/shared/factory-settings-form';
import type { Form as Held } from '@axiboard/shared/factory-settings-draft';
import { useState, type ReactNode } from 'react';
import { accepted, attempt } from '../../ui/attempt';
import { useKeys, useMayLeave, useShell, useUnsaved } from '../../ui/hooks';
import { Form, type FormValues } from '../../ui/form';
import { Message } from '../../ui/state';
import { settingsMenu } from './settings-actions';
import { settingsFields, withValue } from './settings-fields';

export interface SettingsProps {
  readonly projectId: string;
  readonly state: FullState;
  readonly focused: boolean;
  readonly onBack: () => void;
}

/** What Codex and OpenCode are here, the quota the computer reads of them, and whether the OpenRouter key is saved. */
function ProviderLines({ state }: { state: FullState }): ReactNode {
  const view = providersView(state.settings, state.providers, state.providerQuota);
  const named = [['Codex', view.codex] as const, ...(view.opencode ? [['OpenCode', view.opencode] as const] : [])];
  const lines = named.map(([name, one]) => `${name}: ${[one.line, one.quota].filter(Boolean).join(' · ')}`);
  if (view.offered && view.keySaved) lines.push(`${KEY_TEXT.label}: ${savedText(null, view.keyUnreadable)}`);
  return lines.map((line) => <Message key={line} text={line} />);
}

function useSettingsForm({ projectId, state }: SettingsProps) {
  const { link, dialogs } = useShell();
  const [held, setHeld] = useState<Held | null>(null);
  const views = state.folders ?? [];
  const folders = views.map((view) => view.path);
  const form = currentForm(held, state.settings, folders, views);
  const save = async (): Promise<void> => {
    const patch = savePatch(form, state.settings);
    await attempt(dialogs, async () => {
      const answer = accepted(await link.request('save-factory-settings', projectId, patch));
      setHeld(savedForm(answer.settings, folders, views));
      dialogs.notice(saveNotes(saveResultOf(patch, form.draft, answer.settings, state.settings)).join('. '));
    });
  };
  const change = (id: string, value: string | boolean): void => setHeld(withValue(form, state, { id, value }));
  return { form, save, change };
}

export function SettingsScreen(props: SettingsProps): ReactNode {
  const { projectId, state, focused, onBack } = props;
  const shell = useShell();
  const { form, save, change } = useSettingsForm(props);
  // Another view, another project and quitting ask before what was changed is lost.
  useUnsaved(Object.keys(savePatch(form, state.settings)).length ? 'your factory settings' : null);
  const mayLeave = useMayLeave();
  const onModel = (stage: string, id: string): void => change(`opencode:${stage}`, id);
  const changed = (values: FormValues, id: string): void => {
    for (const [field, value] of Object.entries(values)) if (field === id) change(id, value);
  };
  useKeys(focused, [{ key: 'ctrl+o', label: 'more', run: () => void attempt(shell.dialogs, () => settingsMenu(shell, { projectId, state, providers: form.draft.providers, models: form.draft.providerModels, onModel })) }]);
  return (
    <box flexDirection="column" flexGrow={1}>
      <ProviderLines state={state} />
      <Form fields={settingsFields(form, state)} focused={focused} onChange={(values, id) => changed(values, id)} onSubmit={() => void save()} onCancel={() => mayLeave(onBack)} />
    </box>
  );
}
