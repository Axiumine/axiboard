// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A new worktree in a repository: a new, existing or remote branch, or a detached checkout, in a folder from the
// template, with the local files to copy, then the post-create command and a session if asked.
import type { WorktreeRepository, WorktreeSettings } from '@axiboard/shared/remote/dto-git';
import { createdText, type CreateResult } from '@axiboard/shared/worktree-create';
import type { Vcs } from '@axiboard/shared/vcs-id';
import { useContext, useEffect, useState, type ReactNode } from 'react';
import { Form } from '../../ui/form';
import type { FormValues } from '../../ui/form-model';
import { messageOf, useLoaded, useShell } from '../../ui/hooks';
import { PreferencesContext, type Preferences } from '../../ui/preferences';
import { Message, State } from '../../ui/state';
import { refused } from '../git/failure';
import { CliProblem } from '../sessions/cli-check';
import { createFields, refOf, specOf, type Offered } from './create-model';
import { ask, type Ops } from './ops';
import { startInWorktree } from './session';

/** How long after a change the folder is asked from the template. */
export const SUGGEST_MS = 150;

export interface CreatePanelProps {
  readonly ops: Ops;
  readonly repo: WorktreeRepository;
  readonly settings: WorktreeSettings;
  readonly projectId: string;
  readonly vcs: Vcs;
  readonly focused: boolean;
  readonly onDone: () => void;
}

/** The folder the template gives for the ref, until the user writes one. */
function useFolder({ ops, repo }: CreatePanelProps, ref: string, edited: boolean): string {
  const [folder, setFolder] = useState('');
  useEffect(() => {
    if (edited) return undefined;
    let stale = false;
    const timer = setTimeout(() => {
      void ops.link.request('suggest-worktree-path', ops.id, repo.mainPath, ref || 'worktree').then((answer) => {
        if (!stale && answer.path) setFolder(answer.path);
      });
    }, SUGGEST_MS);
    return () => {
      stale = true;
      clearTimeout(timer);
    };
  }, [ops.link, ops.id, repo.mainPath, ref, edited]);
  return folder;
}

/** Runs the post-create command in the new worktree and says how it went. */
async function runPost(ops: Ops, text: string, path: string): Promise<void> {
  ops.say({ kind: 'busy', text: `${text}. Running the post-create command…` });
  const ran = await ask(() => ops.link.request('worktree-run-post-create', ops.id, path));
  if (ran.ok) ops.say({ kind: 'ok', text: `${text}. The post-create command finished.`, output: ran.output });
  else ops.say({ kind: 'error', text: `${text}, but ${ran.error || 'the post-create command failed'}. The worktree is there.`, output: ran.output });
  ops.reload();
}

/** Says what was made, runs the post-create command and opens what was asked. */
async function afterCreate({ ops, projectId }: CreatePanelProps, result: CreateResult, asked: { runPost: boolean; after: string; preferences: Preferences }): Promise<void> {
  const text = createdText(result);
  ops.say({ kind: result.warnings.length ? 'error' : 'ok', text: [text, ...result.warnings].join('. ') });
  ops.reload();
  if (asked.runPost && result.postCreateCmd) await runPost(ops, text, result.worktree.path);
  if (asked.after === 'none') return;
  try {
    await startInWorktree(ops.link, { projectId, path: result.worktree.path }, asked.after, asked.preferences);
  } catch (error) {
    ops.say({ kind: 'error', text: `${text}, but the session did not start: ${messageOf(error)}` });
  }
}

function useCreate(props: CreatePanelProps, offered: Offered) {
  const { ops, repo, onDone } = props;
  const [values, setValues] = useState<FormValues>({});
  const [edited, setEdited] = useState(false);
  const [problem, setProblem] = useState('');
  const preferences = useContext(PreferencesContext);
  const folder = useFolder(props, refOf(offered, values, repo.mainPath), edited);
  const submit = async (given: FormValues): Promise<void> => {
    const built = specOf(offered, given, repo.mainPath);
    setProblem(built.error ?? '');
    if (!built.spec) return;
    onDone();
    ops.say({ kind: 'busy', text: 'Creating the worktree…' });
    const result = await ask(() => ops.link.request('worktree-create', ops.id, built.spec));
    const made = result.value;
    if (!result.ok || !made) {
      ops.say({ kind: 'error', text: result.error || 'Could not create the worktree.' });
      return;
    }
    await afterCreate(props, made, { runPost: given['runPost'] !== false && !!offered.settings.postCreateCmd, after: String(given['after']), preferences });
  };
  const change = (next: FormValues, id: string): void => {
    setValues(next);
    if (id === 'path') setEdited(!!String(next['path']).trim());
  };
  return { fields: createFields(offered, values, folder), problem, submit, change, after: String(values['after'] ?? offered.settings.startAfterCreate) };
}

function CreateForm({ props, offered }: Readonly<{ props: CreatePanelProps; offered: Offered }>): ReactNode {
  const create = useCreate(props, offered);
  return (
    <box flexDirection="column" flexGrow={1} flexShrink={1} flexBasis={0} minHeight={1}>
      {create.problem ? <Message text={create.problem} tone="danger" /> : null}
      <Form fields={create.fields} focused={props.focused} submitLabel="Create worktree" onSubmit={(values) => void create.submit(values)} onChange={create.change} onCancel={props.onDone} />
      <CliProblem runtime={create.after} />
    </box>
  );
}

export function CreatePanel(props: CreatePanelProps): ReactNode {
  const { ops, repo, settings, vcs } = props;
  const { link } = useShell();
  const loaded = useLoaded(`worktree-new:${ops.id}\n${repo.mainPath}`, async () => {
    const [branches, env] = await Promise.all([link.request('list-worktree-branches', ops.id, repo.mainPath), link.request('list-env-files', ops.id, repo.mainPath)]);
    return { branches: refused(branches), env: refused(env) };
  });
  return (
    <box flexDirection="column" flexGrow={1} flexShrink={1} flexBasis={0} minHeight={1}>
      <Message text={`New worktree in ${repo.name}`} tone="accent" />
      <State of={loaded}>{(data) => <CreateForm props={props} offered={{ branches: data.branches, env: data.env, settings, vcs }} />}</State>
    </box>
  );
}
