// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The form of a new worktree and what it sends (worktree-create's spec, as remote-worktrees.js accepts it: no empty
// strings).
//
// Shared with the phone app and Axiboard Server: no DOM, no Node.
import type { Branches, CreatedWorktree, StartAfter, WorktreeRepository } from './remote/dto-git';
import { basename } from './worktree-list';

type CreateMode = 'new' | 'existing' | 'remote' | 'detached';

type CreateSpec = {
  repoPath: string;
  mode: CreateMode;
  branch?: string;
  startPoint?: string;
  remoteBranch?: string;
  path?: string;
  attach?: boolean;
  copyEnv?: string[];
};

/** What worktree-create answers when it made it. */
type CreateResult = CreatedWorktree;

const START_OPTIONS: readonly { key: StartAfter; label: string }[] = [
  { key: 'none', label: 'Nothing' },
  { key: 'claude', label: 'A Claude session' },
  { key: 'codex', label: 'A Codex session' },
  { key: 'opencode', label: 'An OpenCode session' },
  { key: 'terminal', label: 'A terminal' },
];

const CREATE_MODES: readonly { key: CreateMode; label: string }[] = [
  { key: 'new', label: 'New branch' },
  { key: 'existing', label: 'Existing branch' },
  { key: 'remote', label: 'Remote branch' },
  { key: 'detached', label: 'Detached' },
];

const DEFAULT_PATH_TEMPLATE = '$BASE_PATH.worktrees/$REF_NAME';

/** A branch name as a folder name, the same way the computer does it. */
function refFolderName(ref: string): string {
  const name = (ref || '')
    .replace(/[\\/]+/g, '-')
    .replace(/[^A-Za-z0-9._-]+/g, '-')
    .replace(/^[-.]+/, '');
  let end = name.length;
  while (end > 0 && name[end - 1] === '-') end--;
  return name.slice(0, Math.min(end, 80));
}

/** The names the pattern below takes. */
type Variable = 'BASE_PATH' | 'BASE_ROOT' | 'BASE_NAME' | 'REF_NAME' | 'INDEX' | 'PROJECT_ROOT';

type Template = { repo: Pick<WorktreeRepository, 'mainPath'> | null; ref: string; projectRoot: string };

/** The folder template filled in for a preview; the computer adds a number when the folder is taken. */
function previewTemplate(template: string, { repo, ref, projectRoot }: Template): string {
  const base = (repo?.mainPath ?? '').replace(/\.git$/i, '');
  const parts = base.split(/[\\/]/);
  const vars: Readonly<Record<Variable, string>> = {
    BASE_PATH: base,
    BASE_ROOT: parts.slice(0, -1).join('/') || '/',
    BASE_NAME: parts[parts.length - 1] || '',
    REF_NAME: refFolderName(ref) || 'worktree',
    INDEX: '1',
    PROJECT_ROOT: projectRoot || '',
  };
  return (template || '').replace(/\$(BASE_PATH|BASE_ROOT|BASE_NAME|REF_NAME|INDEX|PROJECT_ROOT)/g, (_m, name: Variable) => vars[name]);
}

type RefChoice = { key: string; label: string; disabled?: boolean };

/** Start points for a new branch or a detached checkout: HEAD (''), then local and remote branches. */
function startPointChoices(branches: Branches | null, detached = false): RefChoice[] {
  const head = branches?.mainBranch ? `HEAD of the main worktree (${branches.mainBranch})` : 'HEAD of the main worktree';
  const named = [...(branches?.local || []), ...(branches?.remote || [])].map((b) => ({ key: b.name, label: b.name }));
  return [{ key: '', label: detached ? head.replace('HEAD of', 'The HEAD of') : head }, ...named];
}

/** Local branches; one checked out in a worktree already cannot be picked. */
function existingChoices(branches: Branches | null): RefChoice[] {
  return (branches?.local || []).map((b) => {
    const holder = branches?.checkedOut[b.name];
    return { key: b.name, label: holder ? `${b.name} (in ${basename(holder)})` : b.name, disabled: !!holder };
  });
}

/** The local branch a remote branch becomes: origin/feat → feat. */
function remoteLocalName(branches: Branches | null, remoteName: string): string {
  const remote = branches?.remote.find((b) => b.name === remoteName);
  return remote ? remoteName.slice(remote.remote.length + 1) : '';
}

type CreateForm = {
  repoPath: string;
  mode: CreateMode;
  /** The new branch's name (new). */
  branch: string;
  /** Where a new branch or a detached checkout starts; '' is the main worktree's HEAD. */
  startPoint: string;
  /** The local branch to check out (existing). */
  existing: string;
  remoteBranch: string;
  /** The local branch made from the remote one; '' takes the remote's name. */
  localBranch: string;
  path: string;
  attach: boolean;
  copyEnv: string[];
};

/** The ref a new worktree's folder is named after, as the form stands. */
function formRef(form: CreateForm, branches: Branches | null): string {
  if (form.mode === 'new') return form.branch.trim();
  if (form.mode === 'existing') return form.existing;
  if (form.mode === 'remote') return form.localBranch.trim() || form.remoteBranch;
  return form.startPoint || branches?.mainBranch || 'detached';
}

type Picked = { fields: Partial<CreateSpec> } | { error: string };

/** What each mode takes from the form, or what is missing. */
const FIELDS: Readonly<Record<CreateMode, (form: CreateForm) => Picked>> = {
  new: (form) => {
    const branch = form.branch.trim();
    return branch ? { fields: { branch, ...(form.startPoint ? { startPoint: form.startPoint } : {}) } } : { error: 'Name the new branch.' };
  },
  existing: (form) => (form.existing ? { fields: { branch: form.existing } } : { error: 'Pick a branch.' }),
  remote: (form) => {
    const local = form.localBranch.trim();
    return form.remoteBranch ? { fields: { remoteBranch: form.remoteBranch, ...(local ? { branch: local } : {}) } } : { error: 'Pick a remote branch.' };
  },
  detached: (form) => ({ fields: form.startPoint ? { startPoint: form.startPoint } : {} }),
};

/**
 * worktree-create's spec from the form, or what is missing. Empty values are left out: the phone's channel refuses an
 * empty string where the window's would read it as "none".
 */
function createSpec(form: CreateForm): { spec: CreateSpec; error?: undefined } | { error: string; spec?: undefined } {
  const picked = FIELDS[form.mode](form);
  if ('error' in picked) return { error: picked.error };
  const path = form.path.trim();
  const copyEnv = form.copyEnv.filter(Boolean);
  return { spec: { repoPath: form.repoPath, mode: form.mode, attach: form.attach, ...(path ? { path } : {}), ...picked.fields, ...(copyEnv.length ? { copyEnv } : {}) } };
}

/** A desktop from before says nothing of what it copied. */
type Created = Pick<CreateResult, 'worktree' | 'attached'> & { copied?: string[] };

/** "Created feat (copied .env; attached to the project)". */
function createdText(result: Created): string {
  const label = result.worktree.branch || basename(result.worktree.path);
  const details: string[] = [];
  if (result.copied?.length) details.push(`copied ${result.copied.join(', ')}`);
  if (result.attached) details.push('attached to the project');
  const more = details.join('; ');
  return more ? `Created ${label} (${more})` : `Created ${label}`;
}

export type { CreateMode, CreateSpec, CreateResult, CreateForm, RefChoice };

export { START_OPTIONS, CREATE_MODES, DEFAULT_PATH_TEMPLATE, refFolderName, previewTemplate, startPointChoices, existingChoices, remoteLocalName, formRef, createSpec, createdText };
