// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The form of a new worktree: its fields, from the branches and the env files of the repository, and what it sends.
import type { Branches, WorktreeEnvFiles, WorktreeSettings } from '@axiboard/shared/remote/dto-git';
import { CREATE_MODES, createSpec, existingChoices, formRef, remoteLocalName, START_OPTIONS, startPointChoices, type CreateForm, type CreateMode, type RefChoice } from '@axiboard/shared/worktree-create';
import type { Vcs } from '@axiboard/shared/vcs-id';
import { wtCreateWords } from '@axiboard/shared/worktree-vcs';
import type { Field, FormValues } from '../../ui/form-model';

export interface Offered {
  readonly branches: Branches;
  readonly env: WorktreeEnvFiles;
  readonly settings: WorktreeSettings;
  readonly vcs: Vcs;
}

const choices = (list: readonly RefChoice[]) => list.map((one) => ({ id: one.key, title: one.label, disabled: one.disabled === true }));

const firstOpen = (list: readonly RefChoice[]): string => list.find((one) => !one.disabled)?.key ?? '';

/** With every branch checked out somewhere there is none to send, and the field says where they are. */
const offeredBranches = (list: RefChoice[]): RefChoice[] => (firstOpen(list) ? list : [{ key: '', label: list.map((one) => one.label).join(', '), disabled: true }]);

const text = (values: FormValues, id: string, otherwise = ''): string => String(values[id] ?? otherwise);

/** The fields of what the mode checks out. Mercurial has no remote branches. */
function modeFields(mode: CreateMode, { branches, vcs }: Offered, values: FormValues): Field[] {
  const words = wtCreateWords(vcs === 'hg');
  const start = (id: string, label: string, detached: boolean): Field => ({ kind: 'choice', id, label, value: text(values, id), choices: choices(startPointChoices(branches, detached)) });
  if (mode === 'new') return [{ kind: 'text', id: 'branch', label: words.name, value: '', placeholder: 'feature/my-change' }, start('startPoint', 'Start from', false)];
  if (mode === 'detached') return [start('detachAt', 'At', true)];
  if (mode === 'existing') {
    const list = offeredBranches(existingChoices(branches));
    return [{ kind: 'choice', id: 'existing', label: words.pick, value: firstOpen(list), choices: choices(list) }];
  }
  const remotes = branches.remote.map((one) => ({ key: one.name, label: one.name }));
  const chosen = text(values, 'remoteBranch', firstOpen(remotes));
  return [
    { kind: 'choice', id: 'remoteBranch', label: 'Remote branch', value: firstOpen(remotes), choices: choices(remotes) },
    { kind: 'text', id: 'localBranch', label: 'Local branch', value: remoteLocalName(branches, chosen) },
  ];
}

const modeOf = (values: FormValues): CreateMode => CREATE_MODES.find((mode) => mode.key === values['mode'])?.key ?? 'new';

export function createFields(offered: Offered, values: FormValues, folder: string): Field[] {
  const { env, settings, vcs } = offered;
  const mode = modeOf(values);
  const modes = wtCreateWords(vcs === 'hg').modes;
  const post: Field[] = settings.postCreateCmd ? [{ kind: 'switch', id: 'runPost', label: `Then run ${settings.postCreateCmd}`, value: true, help: 'In the new worktree, before anything opens there.' }] : [];
  return [
    { kind: 'choice', id: 'mode', label: 'Check out', value: 'new', choices: modes.map(([id, title]) => ({ id, title })) },
    ...modeFields(mode, offered, values),
    { kind: 'text', id: 'path', label: 'Folder', value: folder, help: 'From the folder template in Worktree settings. Change it freely.' },
    { kind: 'switch', id: 'attach', label: 'Attach to the project', value: false, help: "Listed with the project's folders and added to new sessions." },
    ...env.files.map((name): Field => ({ kind: 'switch', id: `env.${name}`, label: `Copy ${name}`, value: env.defaults.includes(name) })),
    ...post,
    { kind: 'choice', id: 'after', label: 'Then open', value: settings.startAfterCreate, choices: START_OPTIONS.map((item) => ({ id: item.key, title: item.label })) },
  ];
}

/** The form of the shared model, from the values of the fields. */
export function formOf(offered: Offered, values: FormValues, repoPath: string): CreateForm {
  const valueOf = new Map(createFields(offered, values, text(values, 'path')).map((field) => [field.id, field.value]));
  const read = (id: string): string => String(values[id] ?? valueOf.get(id) ?? '');
  const mode = modeOf(values);
  return {
    repoPath,
    mode,
    branch: read('branch'),
    startPoint: mode === 'detached' ? read('detachAt') : read('startPoint'),
    existing: read('existing'),
    remoteBranch: read('remoteBranch'),
    localBranch: read('localBranch'),
    path: read('path'),
    attach: values['attach'] === true,
    copyEnv: offered.env.files.filter((name) => (values[`env.${name}`] ?? offered.env.defaults.includes(name)) === true),
  };
}

export const refOf = (offered: Offered, values: FormValues, repoPath: string): string => formRef(formOf(offered, values, repoPath), offered.branches);

export const specOf = (offered: Offered, values: FormValues, repoPath: string): ReturnType<typeof createSpec> => createSpec(formOf(offered, values, repoPath));
