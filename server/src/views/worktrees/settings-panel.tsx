// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The project's worktree settings: the folder template, the files copied into a new worktree, the commands run around
// it, and what opens after it.
import type { WorktreeRepository, WorktreeSettings } from '@axiboard/shared/remote/dto-git';
import { DEFAULT_PATH_TEMPLATE, previewTemplate, START_OPTIONS } from '@axiboard/shared/worktree-create';
import { patternsList, patternsText } from '@axiboard/shared/worktree-list';
import { useState, type ReactNode } from 'react';
import { Form } from '../../ui/form';
import type { Field, FormValues } from '../../ui/form-model';
import { Message } from '../../ui/state';
import { ask, type Ops } from './ops';

export interface SettingsPanelProps {
  readonly ops: Ops;
  readonly settings: WorktreeSettings;
  /** A repository to show what the template gives. */
  readonly sample: WorktreeRepository | null;
  readonly focused: boolean;
  readonly onDone: () => void;
}

export function settingsFields(settings: WorktreeSettings, forAgents: boolean): Field[] {
  return [
    { kind: 'text', id: 'pathTemplate', label: 'Folder template', value: settings.pathTemplate, placeholder: DEFAULT_PATH_TEMPLATE, help: '$BASE_PATH $BASE_ROOT $BASE_NAME $REF_NAME $INDEX $PROJECT_ROOT' },
    { kind: 'text', id: 'copyPatterns', label: 'Files to copy (one pattern per line)', value: patternsText(settings.copyPatterns), multiline: true },
    { kind: 'text', id: 'copyIgnores', label: 'Never copy (one pattern per line)', value: patternsText(settings.copyIgnores), multiline: true },
    { kind: 'text', id: 'postCreateCmd', label: 'Post-create command', value: settings.postCreateCmd },
    ...(forAgents ? [{ kind: 'switch', id: 'forAgents', label: 'Also run it in worktrees that agents create', value: settings.postCreateForAgents === true } satisfies Field] : []),
    { kind: 'text', id: 'preRemoveCmd', label: 'Pre-remove command', value: settings.preRemoveCmd },
    { kind: 'choice', id: 'startAfterCreate', label: 'Then open', value: settings.startAfterCreate, choices: START_OPTIONS.map((item) => ({ id: item.key, title: item.label })) },
  ];
}

const patchOf = (values: FormValues) => ({
  pathTemplate: String(values['pathTemplate']).trim(),
  copyPatterns: patternsList(String(values['copyPatterns'])),
  copyIgnores: patternsList(String(values['copyIgnores'])),
  postCreateCmd: String(values['postCreateCmd']).trim(),
  preRemoveCmd: String(values['preRemoveCmd']).trim(),
  startAfterCreate: START_OPTIONS.find((item) => item.key === values['startAfterCreate'])?.key ?? 'none',
});

async function save({ ops, settings, onDone }: SettingsPanelProps, values: FormValues): Promise<void> {
  const patch = patchOf(values);
  let result = await ask(() => ops.link.request('set-worktree-settings', ops.id, patch));
  const forAgents = values['forAgents'] === true;
  if (result.ok && values['forAgents'] !== undefined && forAgents !== (settings.postCreateForAgents === true)) {
    result = await ask(() => ops.link.request('set-worktree-agent-hook', ops.id, { postCreateForAgents: forAgents }));
  }
  if (!result.ok) {
    ops.say({ kind: 'error', text: result.error || 'Could not save the worktree settings.' });
    return;
  }
  ops.say({ kind: 'ok', text: 'Worktree settings saved' });
  ops.reload();
  onDone();
}

export function SettingsPanel(props: SettingsPanelProps): ReactNode {
  const { ops, settings, sample, focused, onDone } = props;
  const [template, setTemplate] = useState(settings.pathTemplate);
  const preview = previewTemplate(template || DEFAULT_PATH_TEMPLATE, { repo: sample, ref: 'feature/example', projectRoot: '' });
  return (
    <box flexDirection="column" flexGrow={1} flexShrink={1} flexBasis={0} minHeight={1}>
      <Message text="Worktree settings" tone="accent" />
      <Message text={`feature/example goes to ${preview}`} />
      <Form fields={settingsFields(settings, ops.link.has('set-worktree-agent-hook'))} focused={focused} onSubmit={(values) => void save(props, values)} onChange={(values) => setTemplate(String(values['pathTemplate']))} onCancel={onDone} />
    </box>
  );
}
