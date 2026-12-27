// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// "Run workflow": the ref ("Use workflow from"), the inputs of the file at that ref, then the run it started.
import * as React from 'react';
import * as AM from '../../../../../shared/src/actions-model';
import { FormDialog } from '../../../ui/FormDialog';
import { actApi, actRemoteOpts } from './controller';
import type { ActionsTabController } from './controller';
import { DispatchFields } from './dispatch-fields';
import type { DispatchForm, RepoData, Workflow } from './types';

/** A field's value as GitHub takes it: a string, "true"/"false" for a checkbox. */
function dispatchValue(el: HTMLInputElement): string {
  if (el.type !== 'checkbox') return el.value;
  return el.checked ? 'true' : 'false';
}

/** The form's values as GitHub takes them. */
function actDispatchValues(root: HTMLElement): Record<string, string> {
  const values: Record<string, string> = {};
  root.querySelectorAll<HTMLInputElement>('[data-input]').forEach((el) => {
    values[String(el.dataset.input)] = dispatchValue(el);
  });
  return values;
}

/** What "Run workflow" holds while it is open: the ref, the form read at that ref, the refs offered, the fields' errors. */
class DispatchSession {
  form: DispatchForm | null;
  ref: string;
  refs: string[] = [];
  errors: Record<string, string> = {};
  /** A new form is new fields (the legacy dialog wrote them again). */
  fieldsKey = 0;
  closed = false;
  readonly firstRef: string;
  private version = 0;
  private listeners = new Set<() => void>();

  constructor(form: DispatchForm | null, ref: string) {
    this.form = form;
    this.ref = ref;
    this.firstRef = ref;
  }

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };
  getVersion = (): number => this.version;
  changed(): void {
    this.version++;
    for (const listener of [...this.listeners]) listener();
  }
}

interface DispatchDialogProps {
  workflow: Workflow;
  session: DispatchSession;
  submit: (values: Record<string, string>) => Promise<void>;
  onCancel: () => void;
  readForm: (value: string) => void;
  fillRefs: (query: string) => void;
}

function DispatchDialog({ workflow, session, submit, onCancel, readForm, fillRefs }: Readonly<DispatchDialogProps>): React.ReactElement {
  React.useSyncExternalStore(session.subscribe, session.getVersion);
  const root = React.useRef<HTMLDivElement>(null);
  const input = React.useRef<HTMLInputElement>(null);
  const latest = React.useRef({ readForm, fillRefs });
  latest.current = { readForm, fillRefs };
  // The ref box's native change (the end of an edit, a pick from the list) has no React prop: the input's own event is read for it.
  React.useEffect(() => {
    const el = input.current;
    if (!el) return undefined;
    let timer: ReturnType<typeof setTimeout> | null = null;
    const onInput = () => {
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => {
        latest.current.fillRefs(el.value.trim());
      }, 250);
    };
    const onChange = () => {
      const value = el.value.trim();
      if (value && value !== session.ref) latest.current.readForm(value);
    };
    el.addEventListener('input', onInput);
    el.addEventListener('change', onChange);
    return () => {
      el.removeEventListener('input', onInput);
      el.removeEventListener('change', onChange);
      if (timer) clearTimeout(timer);
    };
  }, [session]);
  return (
    <FormDialog title={`Run ${workflow.name}`} primaryLabel="Run workflow" focusSelector="#act-dispatch-ref" className="pr-dialog act-dialog act-dispatch" onCancel={onCancel} onSubmit={() => submit(root.current ? actDispatchValues(root.current) : {})}>
      <div className="act-form" ref={root}>
        <label className="act-field">
          <span>Use workflow from</span>
          <input type="text" id="act-dispatch-ref" list="act-dispatch-refs" defaultValue={session.firstRef} spellCheck={false} autoComplete="off" title="A branch or a tag" ref={input} />
          <datalist id="act-dispatch-refs">
            {session.refs.map((name) => (
              <option key={name} value={name}></option>
            ))}
          </datalist>
        </label>
        <div id="act-dispatch-fields">
          <DispatchFields key={session.fieldsKey} form={session.form} errors={session.errors} />
        </div>
      </div>
    </FormDialog>
  );
}

/** What an open "Run workflow" dialog works on. */
interface Dispatch {
  controller: ActionsTabController;
  repoPath: string;
  data: RepoData;
  workflow: Workflow;
  session: DispatchSession;
  close: () => void;
}

/** The inputs GitHub takes, or a throw that keeps the dialog open with the fields' errors drawn. */
function checkedInputs(session: DispatchSession, values: Record<string, string>): Record<string, string> | undefined {
  const form = session.form;
  if (!form || !form.available) throw new Error(form?.reason || 'This workflow cannot be run at that branch or tag.');
  const checked = AM.validateDispatch(form.fields, values);
  session.errors = checked.errors ? { ...checked.errors } : {};
  session.changed();
  if (checked.error) throw new Error(checked.error);
  return checked.inputs;
}

async function submitDispatch({ controller, repoPath, data, workflow, session, close }: Dispatch, values: Record<string, string>): Promise<void> {
  const inputs = checkedInputs(session, values);
  const result = await actApi('editActions', controller.project.id, repoPath, actRemoteOpts(data, { kind: 'dispatch', workflowId: workflow.id, ref: session.ref, inputs }));
  if (!result.ok) throw new Error(result.error || 'GitHub did not run it.');
  close();
  controller.setNotice({ kind: 'ok', text: result.message || 'Workflow run was successfully requested.' });
  if (result.runId) controller.go({ kind: 'run', runId: result.runId, attempt: null, tab: 'summary' });
  else controller.refreshSoon();
}

async function readDispatchForm({ controller, repoPath, data, workflow, session }: Dispatch, value: string): Promise<void> {
  session.ref = value;
  session.form = null;
  session.errors = {};
  session.fieldsKey++;
  session.changed();
  const answer = await actApi<DispatchForm>('getActionsDispatchForm', controller.project.id, repoPath, actRemoteOpts(data, { workflowId: workflow.id, ref: value || null }));
  if (session.closed || session.ref !== value) return;
  session.form = answer.ok ? answer : { error: answer.error || "The workflow's inputs could not be read.", fields: [] };
  session.fieldsKey++;
  session.changed();
}

async function fillDispatchRefs({ controller, repoPath, data, session }: Dispatch, query: string): Promise<void> {
  const refs = await actApi('getActionsRefs', controller.project.id, repoPath, actRemoteOpts(data, { query: query || null }));
  if (!refs.ok || session.closed) return;
  session.refs = [...(refs.branches || []), ...(refs.tags || [])];
  session.changed();
}

/** A session on the form read last for the workflow, at its ref or the default branch. */
function openingSession(data: RepoData, workflow: Workflow): DispatchSession {
  const first: DispatchForm | null = data.dispatch.get(`${workflow.id}@`)?.data || null;
  return new DispatchSession(first, first?.ref || data.repo?.defaultBranch || '');
}

export function actDispatchDialog(controller: ActionsTabController, workflow: Workflow | null): void {
  if (!workflow) return;
  const current = controller.current();
  if (!current) return;
  const { repo, data } = current;
  const state = controller.state;
  const session = openingSession(data, workflow);
  const close = () => {
    session.closed = true;
    state.dialogOpen = false;
    controller.closeDialog();
  };
  const dispatch: Dispatch = { controller, repoPath: repo.path, data, workflow, session, close };
  state.dialogOpen = true;
  controller.showDialog(
    <DispatchDialog
      workflow={workflow}
      session={session}
      submit={(values) => submitDispatch(dispatch, values)}
      onCancel={close}
      readForm={(v) => {
        void readDispatchForm(dispatch, v);
      }}
      fillRefs={(q) => {
        void fillDispatchRefs(dispatch, q);
      }}
    />,
  );
  void fillDispatchRefs(dispatch, '');
  if (!session.form) void readDispatchForm(dispatch, session.ref);
}
