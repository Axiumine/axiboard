// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// "Run pipeline": a branch or a tag, the variables the CI file declares there, and others added by name.
import { useState, type ReactNode } from 'react';
import type { RepoRef } from '@axiboard/shared/issues-model';
import type { RunFormAnswer, RunVariable } from '@axiboard/shared/remote/dto-gitlab';
import { useKeys, useLoaded, useMayLeave, useUnsaved, messageOf } from '../../ui/hooks';
import { Form, Message, State, type Field, type FormValues } from '../../ui/kit';
import { withRemote } from '../forges/repo';
import { editPipelinesFor, gitlabAnswer, useGitlabContext, type GitlabContext } from './gitlab-data';

type Read = Extract<RunFormAnswer, { ok: true }>;

interface Variable {
  readonly key: string;
  readonly value: string;
  readonly variableType: 'env_var' | 'file';
}

const fieldOf = (variable: RunVariable): Field => {
  const base = { id: variable.key, label: variable.key, help: variable.description || undefined };
  if (variable.options.length) return { ...base, kind: 'choice', value: variable.value, choices: variable.options.map((option) => ({ id: option, title: option })) };
  return { ...base, kind: 'text', value: variable.value };
};

/** A variable of one's own: its name, its value and whether it is a file. */
async function ask({ dialogs }: GitlabContext): Promise<Variable | null> {
  const key = await dialogs.prompt({ title: 'Add a variable', label: 'Name, such as DEPLOY_TARGET', verb: 'set' });
  if (!key?.trim()) return null;
  const value = await dialogs.prompt({ title: key.trim(), label: 'Value', verb: 'add' });
  if (value === null) return null;
  const type = await dialogs.pick({
    title: 'Type',
    choices: [
      { id: 'env_var', title: 'Variable' },
      { id: 'file', title: 'File' },
    ],
  });
  return type === null ? null : { key: key.trim(), value, variableType: type === 'file' ? 'file' : 'env_var' };
}

type OnStarted = (pipelineId: number | undefined) => void;

async function start(context: GitlabContext, form: Read, values: FormValues, added: readonly Variable[]) {
  const declared = form.variables.map((variable) => ({ key: variable.key, value: String(values[variable.key]), variableType: 'env_var' as const }));
  const variables = [...declared.filter((one) => !added.some((mine) => mine.key === one.key)), ...added];
  return editPipelinesFor(context, { kind: 'run', ref: form.ref, variables });
}

function Fields({ context, form, focused, onDone }: Readonly<{ context: GitlabContext; form: Read; focused: boolean; onDone: OnStarted }>): ReactNode {
  const [added, setAdded] = useState<readonly Variable[]>([]);
  const [edited, setEdited] = useState(false);
  const saved = useUnsaved(edited || added.length ? 'the variables of the pipeline' : null);
  const add = async (): Promise<void> => {
    const variable = await ask(context);
    if (variable) setAdded((was) => [...was.filter((one) => one.key !== variable.key), variable]);
  };
  const submit = async (values: FormValues): Promise<void> => {
    const made = await start(context, form, values, added);
    if (!made) return;
    setEdited(false);
    setAdded([]);
    saved();
    onDone(made.pipelineId);
  };
  useKeys(focused, [{ key: 'ctrl+a', label: 'add variable', run: () => void add() }]);
  return (
    <>
      {added.map((variable) => (
        <Message key={variable.key} text={`${variable.key}=${variable.value} (${variable.variableType === 'file' ? 'File' : 'Variable'})`} />
      ))}
      <Form fields={form.variables.map(fieldOf)} focused={focused} submitLabel="Run pipeline" onSubmit={(values) => void submit(values)} onChange={() => setEdited(true)} />
    </>
  );
}

export function RunPipeline({ repo, focused, onDone }: Readonly<{ repo: RepoRef; focused: boolean; onDone: OnStarted }>): ReactNode {
  const [at, setAt] = useState<string>();
  const context = useGitlabContext(repo, () => undefined);
  const mayLeave = useMayLeave();
  const form = useLoaded(`run-form ${at ?? ''}`, async (link) => gitlabAnswer(await link.request('get-gitlab-run-form', repo.projectId, repo.folder, withRemote(repo, at ? { ref: at } : {}))));
  const data = form.data && 'variables' in form.data ? form.data : null;
  const pickRef = async (): Promise<void> => {
    if (!data) return;
    // The engine lists the first branches and tags only: the others are found by their name.
    const query = (await context.dialogs.prompt({ title: 'Branch or tag', label: 'Search by name (empty for the first ones)', verb: 'find' }))?.trim();
    if (query === undefined) return;
    const found = gitlabAnswer(await context.link.request('get-gitlab-run-form', repo.projectId, repo.folder, withRemote(repo, { ref: data.ref, ...(query ? { query } : {}) })));
    const choices = [...found.branches.map((name) => ({ id: name, title: name })), ...found.tags.map((name) => ({ id: name, title: name, detail: 'tag' }))];
    const chosen = await context.dialogs.pick({ title: 'Branch or tag', choices, initial: data.ref });
    if (chosen !== null) mayLeave(() => setAt(chosen));
  };
  useKeys(focused, [{ key: 'ctrl+f', label: 'branch', run: () => void pickRef().catch((error: unknown) => context.dialogs.notice(messageOf(error), 'error')) }]);
  return (
    <>
      <Message text="Run pipeline" tone="text" />
      <State of={form}>
        {() =>
          data ? (
            <>
              <Message text={`Run for: ${data.ref} (ctrl+f changes it)`} />
              <Fields key={data.ref} context={context} form={data} focused={focused} onDone={onDone} />
            </>
          ) : null
        }
      </State>
    </>
  );
}
