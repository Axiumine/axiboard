// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// "Run workflow", with the inputs of the workflow file at a branch or tag, and the review of the deployments a run
// waits for.
import { useState, type ReactNode } from 'react';
import { validateDispatch } from '@axiboard/shared/actions-model';
import type { RepoRef } from '@axiboard/shared/issues-model';
import type { DispatchAnswer, DispatchField, Workflow } from '@axiboard/shared/remote/dto-actions';
import { useKeys, useLoaded, useMayLeave, useUnsaved } from '../../ui/hooks';
import { Form, Message, State, type Field, type FormValues } from '../../ui/kit';
import { pickMany } from '../forges/dialogs';
import { withRemote } from '../forges/repo';
import { answered, type Succeeded } from '../forges/text';
import { editActions, useActionsContext, type ActionsContext } from './actions-data';
import type { ReadRun } from './actions-run';

const choicesOf = (options: readonly string[]): { id: string; title: string }[] => options.map((option) => ({ id: option, title: option }));

function fieldOf(field: DispatchField, environments: readonly string[]): Field {
  const label = field.required ? `${field.name} *` : field.name;
  const base = { id: field.name, label, help: field.description || undefined };
  if (field.type === 'boolean') return { ...base, kind: 'switch', value: field.default === 'true' };
  const options = field.type === 'environment' ? environments : field.options;
  if (field.type === 'choice' || (field.type === 'environment' && options.length)) return { ...base, kind: 'choice', value: field.default || (options[0] ?? ''), choices: choicesOf(options) };
  return { ...base, kind: 'text', value: field.default };
}

interface DispatchProps {
  readonly context: ActionsContext;
  readonly workflow: Workflow;
  readonly form: Extract<Succeeded<DispatchAnswer>, { ok: true }>;
  readonly focused: boolean;
  readonly onDone: () => void;
}

function DispatchFields({ context, workflow, form, focused, onDone }: DispatchProps): ReactNode {
  const [edited, setEdited] = useState(false);
  const saved = useUnsaved(edited ? `the inputs of ${workflow.name}` : null);
  const run = async (values: FormValues): Promise<void> => {
    const checked = validateDispatch(form.fields, values);
    if (!checked.inputs) {
      context.dialogs.notice(checked.error, 'error');
      return;
    }
    if (!(await editActions(context, { kind: 'dispatch', workflowId: workflow.id, ref: form.ref, inputs: checked.inputs }))) return;
    setEdited(false);
    saved();
    onDone();
  };
  if (!form.available || !form.canWrite) return <Message text={form.reason || 'This workflow cannot be run from here.'} />;
  return (
    <>
      {form.fields.length ? null : <Message text="This workflow takes no inputs." />}
      <Form fields={form.fields.map((field) => fieldOf(field, form.environments))} focused={focused} submitLabel="Run workflow" onSubmit={(values) => void run(values)} onChange={() => setEdited(true)} />
    </>
  );
}

export function Dispatch({ repo, workflow, focused, onDone }: Readonly<{ repo: RepoRef; workflow: Workflow; focused: boolean; onDone: () => void }>): ReactNode {
  const [ref, setRef] = useState<string | null>(null);
  const context = useActionsContext(repo, () => undefined);
  const mayLeave = useMayLeave();
  const form = useLoaded(`dispatch ${workflow.id} ${ref ?? ''}`, async (link) => answered(await link.request('get-actions-dispatch-form', repo.projectId, repo.folder, withRemote(repo, { workflowId: workflow.id, ...(ref ? { ref } : {}) })), 'The workflow could not be read.'));
  const pickRef = async (): Promise<void> => {
    // The computer gives the first 50 that hold what is typed.
    const query = await context.dialogs.prompt({ title: 'Use workflow from', label: 'Find a branch or tag (empty lists the first)', verb: 'find' });
    if (query === null) return;
    const refs = answered(await context.link.request('get-actions-refs', repo.projectId, repo.folder, withRemote(repo, query.trim() ? { query: query.trim() } : {})), 'The branches could not be read.');
    const chosen = await context.dialogs.pick({ title: 'Use workflow from', choices: [...choicesOf(refs.branches), ...refs.tags.map((tag) => ({ id: tag, title: tag, detail: 'tag' }))] });
    // Another branch is another form: what was filled in goes with this one.
    if (chosen !== null) mayLeave(() => setRef(chosen));
  };
  useKeys(focused, [{ key: 'ctrl+f', label: 'branch', run: () => void pickRef().catch((error: unknown) => context.dialogs.notice(String(error), 'error')) }]);
  return (
    <>
      <Message text={`Run ${workflow.name}`} tone="text" />
      <State of={form}>
        {(answer) => (
          <>
            <Message text={`Use workflow from: ${answer.ref} (ctrl+f changes it)`} />
            <DispatchFields key={answer.ref} context={context} workflow={workflow} form={answer} focused={focused} onDone={onDone} />
          </>
        )}
      </State>
    </>
  );
}

/**
 * The comment, then the last yes: the answer is sent on that yes alone. Leaving either one (null) sends nothing, as a
 * deployment that starts cannot be called back.
 */
async function lastWord({ dialogs, change }: ActionsContext, environments: string, state: 'approved' | 'rejected'): Promise<string | null> {
  if (!change.ready()) return null;
  const comment = await dialogs.prompt({ title: 'Leave a comment (empty sends none)', verb: 'send', multiline: true });
  if (comment === null) return null;
  const yes = state === 'approved' ? 'Approve and deploy' : 'Reject';
  return (await dialogs.confirm({ title: `${yes}?`, text: environments, yes, danger: true, allows: state === 'approved' })) ? comment.trim() : null;
}

/** Approve and deploy, or reject, the environments the account may review. */
export async function reviewDeployments(context: ActionsContext, run: ReadRun): Promise<boolean> {
  const { dialogs } = context;
  const open = run.pendingDeployments.filter((one) => one.canApprove && one.environment.id !== null);
  if (!open.length) {
    dialogs.notice('Nothing of this run waits for your review now.');
    return false;
  }
  const choices = open.map((one) => ({ id: String(one.environment.id), title: one.environment.name, detail: `Reviewers: ${one.reviewers.map((reviewer) => reviewer.name).join(', ')}` }));
  const chosen = await pickMany(
    dialogs,
    'Review deployments',
    choices,
    choices.map((one) => one.id),
  );
  if (!chosen?.size) return false;
  const state = await dialogs.pick({
    title: 'Review deployments',
    choices: [
      { id: 'approved', title: 'Approve and deploy' },
      { id: 'rejected', title: 'Reject' },
    ],
  });
  if (state !== 'approved' && state !== 'rejected') return false;
  const names = choices.filter((one) => chosen.has(one.id)).map((one) => one.title);
  const comment = await lastWord(context, names.join(', '), state);
  if (comment === null) return false;
  return editActions(context, { kind: 'review-deployments', runId: run.run.id, environmentIds: [...chosen].map(Number), state, ...(comment ? { comment } : {}) });
}
