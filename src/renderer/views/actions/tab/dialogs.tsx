// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Actions tab's menus and dialogs, as project-actions-view.js opens them:
// the run's and the workflow's "…" menus (showContextMenu), the filter menus
// (prOpenCheckMenu), the confirmations, "Re-run", "Create status badge" and
// "Run workflow". The dialogs are React <FormDialog>s the tab draws beside its
// page (controller.showDialog); the filter menu's body is a React root in the
// element prOpenCheckMenu makes (the Pull Requests view's menu shell).
import * as React from 'react';
import * as AM from '../../../../../shared/src/actions-model';
import { pageDeps } from '../page-deps';
import { mountIsland } from '../../../app/mount';
import { FormDialog } from '../../../ui/FormDialog';
import { actApi, actRemoteOpts, actWorkflow } from './controller';
import type { ActionsTabController, Answer } from './controller';
import { PICONS } from './icons';
import type { DispatchField as DispatchFieldSpec, DispatchForm, Entry, Page, RepoData, Run, Workflow } from './types';

export function actOpenWeb(url: string | null | undefined, title: string): void {
  if (!url) return;
  pageDeps.openWebPagePanel({ url, title });
}

export function actOpenGitHubPage(data: RepoData, page: string): void {
  if (!data.repo) return;
  const spec = AM.GITHUB_PAGES[page];
  actOpenWeb(AM.githubPage(data.repo, page), spec ? spec.label : 'GitHub');
}

const runMetaText = (run: Run): string => `${run.workflow} #${run.number}: ${AM.triggerText(run)}`;

/** The "…" of a run in the list, as far as the account may. */
export function actRunMenuItems(run: Run, { canWrite = false } = {}): { key?: string; label?: string; danger?: boolean; sep?: boolean }[] {
  const active = AM.isActive(run.status);
  const items: { key?: string; label?: string; danger?: boolean; sep?: boolean }[] = [{ key: 'view-file', label: 'View workflow file' }];
  if (canWrite) {
    if (active) items.push({ key: 'cancel', label: 'Cancel run' });
    if (!active) items.push({ key: 'rerun', label: 'Re-run all jobs' });
    if (!active && ['failure', 'cancelled', 'timed_out', 'startup_failure'].includes(run.conclusion || '')) items.push({ key: 'rerun-failed', label: 'Re-run failed jobs' });
    if (run.conclusion === 'action_required') items.push({ key: 'approve', label: 'Approve and run' });
  }
  items.push({ sep: true }, { key: 'web', label: 'Open on GitHub here' }, { key: 'browser', label: 'Open in the browser' });
  if (canWrite && !active) items.push({ sep: true }, { key: 'delete', label: 'Delete workflow run', danger: true });
  return items;
}

interface ConfirmOptions {
  title: string; body: React.ReactNode; primaryLabel: string; danger?: boolean; cancelLabel?: string;
  params: Record<string, unknown> | (() => Record<string, unknown>); focusSelector?: string; after?: ((result: Answer) => void) | null;
}

/**
 * A confirmation that runs one change (actions-edits.js): its error stays in
 * the dialog, success closes it, shows GitHub's words and reads again.
 */
export function actConfirm(controller: ActionsTabController, { title, body, primaryLabel, danger = false, cancelLabel = 'Cancel', params, focusSelector = '.gg-dialog-cancel', after = null }: ConfirmOptions): void {
  const current = controller.current();
  if (!current) return;
  const { repo, data } = current;
  const state = controller.state;
  state.dialogOpen = true;
  controller.showDialog(
    <FormDialog
      title={title} primaryLabel={primaryLabel} cancelLabel={cancelLabel} primaryDanger={danger} focusSelector={focusSelector} className="pr-dialog act-dialog"
      onCancel={() => { state.dialogOpen = false; controller.closeDialog(); }}
      onSubmit={async () => {
        const values = typeof params === 'function' ? params() : params;
        const result = await actApi('editActions', controller.project.id, repo.path, actRemoteOpts(data, values));
        if (!result?.ok) throw new Error(result?.error || 'GitHub did not do it.');
        controller.closeDialog();
        state.dialogOpen = false;
        controller.setNotice({ kind: 'ok', text: result.message || 'Done.' });
        if (after) after(result);
        // GitHub takes a moment to show a new run, a cancelled one or a re-run.
        controller.refreshSoon();
      }}
    >{body}</FormDialog>,
  );
}

/** A change that needs no confirming (as GitHub's Enable workflow): done, then a notice either way. */
export async function actEditNow(controller: ActionsTabController, params: Record<string, unknown>, after: ((result: Answer) => void) | null = null): Promise<void> {
  const current = controller.current();
  if (!current) return;
  const { repo, data } = current;
  const result = await actApi('editActions', controller.project.id, repo.path, actRemoteOpts(data, params));
  controller.setNotice(result?.ok ? { kind: 'ok', text: result.message || 'Done.' } : { kind: 'error', text: result?.error || 'GitHub did not do it.' });
  if (result?.ok && after) after(result);
  controller.refreshSoon();
}

export function actRerunDialog(controller: ActionsTabController, run: Run, { failedOnly = false, jobId = null, jobName = '' }: { failedOnly?: boolean; jobId?: number | string | null; jobName?: string } = {}): void {
  const debug = React.createRef<HTMLInputElement>();
  const body = (
    <>
      <p>{jobId ? `This re-runs ${jobName} and the jobs that depend on it.` : failedOnly ? 'This re-runs the failed jobs and the jobs that depend on them.' : 'This re-runs every job of the run.'}</p>
      <label className="act-check"><input type="checkbox" id="act-debug" ref={debug} />{' '}<span>Enable debug logging</span></label>
      <p className="act-subtle">Re-runs use the run&apos;s commit, ref and actor. GitHub allows them for 30 days after the run, 50 at most.</p>
    </>
  );
  actConfirm(controller, {
    title: jobId ? `Re-run ${jobName}` : (failedOnly ? 'Re-run failed jobs' : 'Re-run all jobs'),
    body,
    primaryLabel: 'Re-run jobs',
    focusSelector: '.gg-dialog-primary',
    params: () => {
      const on = !!debug.current?.checked;
      if (jobId) return { kind: 'rerun-job', jobId: Number(jobId), debug: on };
      return { kind: 'rerun', runId: Number(run.id), failedOnly, debug: on };
    },
  });
}

interface BadgeBase { name: string; host: string; owner: string; repo: string; file: string }

/** "Create status badge": the Markdown follows the branch and event fields. */
function BadgeDialog({ controller, base, events }: { controller: ActionsTabController; base: BadgeBase; events: string[] }): React.ReactElement {
  const state = controller.state;
  const branch = React.useRef<HTMLInputElement>(null);
  const event = React.useRef<HTMLSelectElement>(null);
  const markdownField = React.useRef<HTMLTextAreaElement>(null);
  const markdown = (b: string, e: string) => AM.badgeMarkdown({ ...base, branch: b, event: e });
  // The Markdown box is read-only text the fields rewrite: its value is set, not re-rendered (its first text stays what was drawn).
  const update = () => {
    if (markdownField.current && branch.current && event.current) markdownField.current.value = markdown(branch.current.value.trim(), event.current.value);
  };
  return (
    <FormDialog
      title="Create status badge" primaryLabel="Copy status badge Markdown" focusSelector="#act-badge-branch" className="pr-dialog act-dialog"
      onCancel={() => { state.dialogOpen = false; controller.closeDialog(); }}
      onSubmit={async () => {
        (window.api as unknown as { writeClipboard?: (text: string) => void }).writeClipboard?.(markdownField.current?.value ?? '');
        controller.closeDialog();
        state.dialogOpen = false;
        controller.setNotice({ kind: 'ok', text: 'The status badge\'s Markdown is copied.' });
      }}
    >
      <div className="act-form">
        <label className="act-field"><span>Branch</span><input type="text" id="act-badge-branch" placeholder="Default branch" defaultValue="" spellCheck={false} ref={branch} onInput={update} /></label>
        <label className="act-field"><span>Event</span><select id="act-badge-event" ref={event} onChange={update}><option value="">Default</option>{events.map(e => <option key={e} value={e}>{e}</option>)}</select></label>
        <label className="act-field"><span>Markdown</span><textarea id="act-badge-md" rows={3} readOnly spellCheck={false} defaultValue={markdown('', '')} ref={markdownField} /></label>
      </div>
    </FormDialog>
  );
}

export function actBadgeDialog(controller: ActionsTabController, workflow: Workflow): void {
  const current = controller.current();
  if (!current || !current.data.repo) return;
  const { data } = current;
  const repo = data.repo as NonNullable<RepoData['repo']>;
  const form = data.dispatch.get(`${workflow.id}@`)?.data;
  const events = (form?.events || []).length ? form?.events as string[] : ['push', 'pull_request', 'schedule', 'workflow_dispatch'];
  const base = { name: workflow.name, host: repo.host, owner: repo.owner, repo: repo.repo, file: workflow.file };
  controller.state.dialogOpen = true;
  controller.showDialog(<BadgeDialog controller={controller} base={base} events={events} />);
}

const Loading = ({ text }: { text: string }): React.ReactElement => <div className="git-loading act-loading"><span className="git-loading-dot"></span>{text}</div>;

/** One "Run workflow" field, as GitHub draws it for its type. */
export function DispatchField({ field, environments = [], error = '' }: { field: DispatchFieldSpec; environments?: string[]; error?: string }): React.ReactElement {
  const id = `act-in-${field.name}`;
  const label = <>{field.description || field.name}{field.required ? <>{' '}<span className="act-required" title="Required">*</span></> : null}</>;
  if (field.type === 'boolean') {
    return <label className="act-check act-field--bool"><input type="checkbox" id={id} data-input={field.name} defaultChecked={field.default === 'true'} />{' '}<span>{label}</span></label>;
  }
  let control: React.ReactElement;
  if (field.type === 'choice') {
    control = <select id={id} data-input={field.name} defaultValue={field.default}>{(field.options || []).map(o => <option key={o} value={o}>{o}</option>)}</select>;
  } else if (field.type === 'environment' && environments.length) {
    // The empty choice is never the marked one (the legacy markup only marked a named default).
    control = <select id={id} data-input={field.name} defaultValue={field.default || undefined}>{field.required ? null : <option value=""></option>}{environments.map(e => <option key={e} value={e}>{e}</option>)}</select>;
  } else {
    control = <input type={field.type === 'number' ? 'number' : 'text'} id={id} data-input={field.name} defaultValue={field.default ?? ''} spellCheck={false} step={field.type === 'number' ? 'any' : undefined} />;
  }
  return <label className="act-field"><span>{label}</span>{control}<span className="act-field-error" data-error-for={field.name} hidden={!error}>{error}</span></label>;
}

export function DispatchFields({ form, errors = {} }: { form: DispatchForm | null; errors?: Record<string, string> }): React.ReactElement {
  if (!form) return <Loading text="Reading the workflow's inputs…" />;
  if (form.error) return <div className="act-field-error">{form.error}</div>;
  if (!form.available) return <div className="act-banner act-banner--warn"><span>{form.reason || 'This workflow cannot be run from here.'}</span></div>;
  if (!form.fields.length) return <p className="act-subtle">This workflow takes no inputs.</p>;
  return <>{form.fields.map(f => <DispatchField key={f.name} field={f} environments={form.environments || []} error={errors[f.name]} />)}</>;
}

/** The form's values as GitHub takes them: strings, "true"/"false" for checkboxes. */
function actDispatchValues(root: HTMLElement): Record<string, string> {
  const values: Record<string, string> = {};
  root.querySelectorAll<HTMLInputElement>('[data-input]').forEach((el) => {
    values[el.dataset.input as string] = el.type === 'checkbox' ? (el.checked ? 'true' : 'false') : el.value;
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
    return () => { this.listeners.delete(listener); };
  };
  getVersion = (): number => this.version;
  changed(): void {
    this.version++;
    for (const listener of [...this.listeners]) listener();
  }
}

function DispatchDialog({ controller, workflow, session, submit, onCancel, readForm, fillRefs }: {
  controller: ActionsTabController; workflow: Workflow; session: DispatchSession;
  submit: (values: Record<string, string>) => Promise<void>; onCancel: () => void; readForm: (value: string) => void; fillRefs: (query: string) => void;
}): React.ReactElement {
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
    const onInput = () => { if (timer) clearTimeout(timer); timer = setTimeout(() => { latest.current.fillRefs(el.value.trim()); }, 250); };
    const onChange = () => { const value = el.value.trim(); if (value && value !== session.ref) latest.current.readForm(value); };
    el.addEventListener('input', onInput);
    el.addEventListener('change', onChange);
    return () => { el.removeEventListener('input', onInput); el.removeEventListener('change', onChange); if (timer) clearTimeout(timer); };
  }, [session]);
  return (
    <FormDialog
      title={`Run ${workflow.name}`} primaryLabel="Run workflow" focusSelector="#act-dispatch-ref" className="pr-dialog act-dialog act-dispatch"
      onCancel={onCancel}
      onSubmit={() => submit(root.current ? actDispatchValues(root.current) : {})}
    >
      <div className="act-form" ref={root}>
        <label className="act-field"><span>Use workflow from</span><input type="text" id="act-dispatch-ref" list="act-dispatch-refs" defaultValue={session.firstRef} spellCheck={false} autoComplete="off" title="A branch or a tag" ref={input} /><datalist id="act-dispatch-refs">{session.refs.map(name => <option key={name} value={name}></option>)}</datalist></label>
        <div id="act-dispatch-fields"><DispatchFields key={session.fieldsKey} form={session.form} errors={session.errors} /></div>
      </div>
    </FormDialog>
  );
}

/** "Run workflow": the ref ("Use workflow from"), the inputs of the file at that ref, then the run it started. */
export function actDispatchDialog(controller: ActionsTabController, workflow: Workflow | null): void {
  if (!workflow) return;
  const current = controller.current();
  if (!current) return;
  const { repo, data } = current;
  const state = controller.state;
  const first: DispatchForm | null = data.dispatch.get(`${workflow.id}@`)?.data || null;
  const session = new DispatchSession(first, first?.ref || data.repo?.defaultBranch || '');
  const close = () => { session.closed = true; state.dialogOpen = false; controller.closeDialog(); };
  const submit = async (values: Record<string, string>) => {
    const form = session.form;
    if (!form || !form.available) throw new Error(form?.reason || 'This workflow cannot be run at that branch or tag.');
    const checked = AM.validateDispatch(form.fields as AM.DispatchField[], values);
    session.errors = checked.errors ? { ...checked.errors } : {};
    session.changed();
    if (checked.error) throw new Error(checked.error);
    const result = await actApi('editActions', controller.project.id, repo.path, actRemoteOpts(data, { kind: 'dispatch', workflowId: workflow.id, ref: session.ref, inputs: checked.inputs }));
    if (!result?.ok) throw new Error(result?.error || 'GitHub did not run it.');
    close();
    controller.setNotice({ kind: 'ok', text: result.message || 'Workflow run was successfully requested.' });
    if (result.runId) controller.go({ kind: 'run', runId: result.runId, attempt: null, tab: 'summary' });
    else controller.refreshSoon();
  };
  const readForm = async (value: string) => {
    session.ref = value;
    session.form = null;
    session.errors = {};
    session.fieldsKey++;
    session.changed();
    const answer = await actApi('getActionsDispatchForm', controller.project.id, repo.path, actRemoteOpts(data, { workflowId: workflow.id, ref: value || null }));
    if (session.closed || session.ref !== value) return;
    session.form = answer?.ok ? answer as unknown as DispatchForm : { error: answer?.error || 'The workflow\'s inputs could not be read.', fields: [] };
    session.fieldsKey++;
    session.changed();
  };
  const fillRefs = async (query: string) => {
    const refs = await actApi('getActionsRefs', controller.project.id, repo.path, actRemoteOpts(data, { query: query || null }));
    if (!refs?.ok || session.closed) return;
    session.refs = [...(refs.branches || []), ...(refs.tags || [])];
    session.changed();
  };
  state.dialogOpen = true;
  controller.showDialog(
    <DispatchDialog controller={controller} workflow={workflow} session={session} submit={submit} onCancel={close} readForm={(v) => { void readForm(v); }} fillRefs={(q) => { void fillRefs(q); }} />,
  );
  void fillRefs('');
  if (!session.form) void readForm(session.ref);
}

// --- The menus ---

interface MenuItem { label?: string; danger?: boolean; sep?: boolean; onClick?: () => void }
const showMenu = (items: MenuItem[], button: HTMLElement): void => { pageDeps.showContextMenu(items, { anchor: button }); };

export function actRunMenu(controller: ActionsTabController, button: HTMLElement, run: Run): void {
  const current = controller.current();
  if (!current) return;
  const { data } = current;
  const run2 = { ...run };
  const handlers: Record<string, () => void> = {
    'view-file': () => controller.go({ kind: 'run', runId: run.id, attempt: null, tab: 'workflow' }),
    cancel: () => { actConfirm(controller, { title: `Cancel workflow run #${run.number}?`, body: <p>{run.title}</p>, primaryLabel: 'Cancel run', danger: true, cancelLabel: 'Keep running', params: { kind: 'cancel', runId: run.id } }); },
    rerun: () => { actRerunDialog(controller, run2, { failedOnly: false }); },
    'rerun-failed': () => { actRerunDialog(controller, run2, { failedOnly: true }); },
    approve: () => { actConfirm(controller, { title: 'Approve and run', body: <p>This pull request comes from a fork. Approving runs its workflows with this repository&apos;s settings: read its changes first.</p>, primaryLabel: 'Approve and run', params: { kind: 'approve-fork', runId: run.id } }); },
    web: () => actOpenWeb(run.url, `${run.workflow} #${run.number}`),
    browser: () => (window.api as unknown as { openExternal?: (url: string) => void }).openExternal?.(run.url),
    delete: () => {
      actConfirm(controller, {
        title: 'Delete workflow run?', body: <><p>Are you sure you want to permanently delete this workflow run? This cannot be undone.</p><p className="act-subtle">{runMetaText(run)}</p></>,
        primaryLabel: 'Yes, permanently delete this workflow run', danger: true, params: { kind: 'delete-run', runId: run.id },
        after: () => { if (data.page.kind === 'run' && String(data.page.runId) === String(run.id)) controller.back(); },
      });
    },
  };
  showMenu(actRunMenuItems(run, { canWrite: !!data.repo?.canWrite }).map(item => (item.sep ? { sep: true } : {
    label: item.label, danger: !!item.danger, onClick: handlers[item.key as string],
  })), button);
}

export function actWorkflowMenu(controller: ActionsTabController, button: HTMLElement, workflow: Workflow | null): void {
  if (!workflow) return;
  const current = controller.current();
  if (!current) return;
  const { repo, data } = current;
  const canWrite = !!data.repo?.canWrite;
  const items: MenuItem[] = [];
  if (!workflow.dynamic) items.push({ label: 'View workflow file', onClick: () => controller.go({ kind: 'file', path: workflow.path, ref: data.repo?.defaultBranch || 'HEAD' }) });
  items.push({ label: 'Create status badge', onClick: () => actBadgeDialog(controller, workflow) });
  if (canWrite && !workflow.dynamic) {
    items.push({ sep: true });
    if (workflow.state === 'active') {
      items.push({
        label: 'Disable workflow', danger: true,
        onClick: () => {
          actConfirm(controller, {
            title: 'Disable workflow?', body: <p>{workflow.name} stops running on its triggers until it is enabled again. Runs already going go on; re-runs are refused while it is disabled.</p>,
            primaryLabel: 'Disable workflow', danger: true, params: { kind: 'disable', workflowId: workflow.id }, after: () => controller.workflowChanged(repo.path, workflow.id),
          });
        },
      });
    } else {
      items.push({ label: 'Enable workflow', onClick: () => { void actEditNow(controller, { kind: 'enable', workflowId: workflow.id }, () => controller.workflowChanged(repo.path, workflow.id)); } });
    }
  }
  items.push({ sep: true }, { label: 'Open on GitHub here', onClick: () => actOpenWeb(workflow.url && data.repo ? `https://${data.repo.host}/${data.repo.owner}/${data.repo.repo}/actions/workflows/${encodeURIComponent(workflow.file)}` : workflow.url, workflow.name) });
  showMenu(items, button);
}

interface FilterOption { value: string; label: string }
interface FilterSnapshot { list: FilterOption[]; filter: string }

/** What a filter menu shows: the options offered and the text typed in its box. */
class FilterMenuStore {
  private snap: FilterSnapshot;
  private listeners = new Set<() => void>();
  constructor(list: FilterOption[]) { this.snap = { list, filter: '' }; }
  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => { this.listeners.delete(listener); };
  };
  getSnapshot = (): FilterSnapshot => this.snap;
  /** actOpenFilterMenu's paint(menu, list, filter). */
  paint(list: FilterOption[], filter = ''): void {
    this.snap = { list, filter };
    for (const listener of [...this.listeners]) listener();
  }
}

/** The menu's content: its title, the search box, "Clear this filter" and the options (the shell is prOpenCheckMenu's). */
function FilterMenu({ store, title, filterKey, currentValue, onChoose, onType }: {
  store: FilterMenuStore; title: string; filterKey: string; currentValue: string; onChoose: (value: string) => void; onType: (text: string) => void;
}): React.ReactElement {
  const { list, filter } = React.useSyncExternalStore(store.subscribe, store.getSnapshot);
  const shown = list.filter(o => !filter || o.label.toLowerCase().includes(filter.toLowerCase())).slice(0, 200);
  const typed = filter && (filterKey === 'branch' || filterKey === 'actor') && !shown.some(o => o.value === filter) ? [{ value: filter, label: `${filter}` }] : [];
  const options = [...typed, ...shown];
  return (
    <>
      <div className="act-menu-head">{title}</div>
      <input
        type="search" className="act-menu-filter" placeholder="Filter" aria-label={title}
        onInput={e => onType(e.currentTarget.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter' && e.currentTarget.value && (filterKey === 'branch' || filterKey === 'actor')) { e.preventDefault(); onChoose(e.currentTarget.value); }
        }}
      />
      {currentValue ? <button type="button" className="pr-filter-reset" data-act="clear" onClick={() => onChoose('')}>Clear this filter</button> : null}
      <div className="act-menu-options">
        {options.length ? options.map(o => (
          <button key={o.value} type="button" className={`pr-filter-option act-menu-option${o.value === currentValue ? ' is-on' : ''}`} data-value={o.value} onClick={() => onChoose(o.value)}>
            {o.value === currentValue ? PICONS.check(11) : <span className="act-menu-tick"></span>}<span>{o.label}</span>
          </button>
        )) : <div className="pr-filter-empty">Nothing matches</div>}
      </div>
    </>
  );
}

/** The menus that set one qualifier of the search: Workflow, Event, Status, Branch, Actor. */
export async function actOpenFilterMenu(controller: ActionsTabController, button: HTMLElement, key: string): Promise<void> {
  const current = controller.current();
  if (!current) return;
  const { repo, data } = current;
  const parsed = AM.parseQuery(data.query) as Record<string, string | undefined>;
  const currentValue = parsed[key] || '';
  const choose = (value: string) => {
    data.query = AM.setQualifier(data.query, key, value);
    data.pageNo = 1;
    pageDeps.prCloseFilterMenu();
    controller.paintMain({ force: true });
    void controller.loadRuns();
  };
  let options: FilterOption[] = [];
  if (key === 'workflow') options = (data.workflows.data?.workflows || []).map(w => ({ value: w.name, label: w.name }));
  else if (key === 'event') options = AM.EVENTS.map(e => ({ value: e, label: e }));
  else if (key === 'is') options = AM.STATUS_FILTERS.map(s => ({ value: s.value, label: s.label }));
  else if (key === 'actor') {
    const seen = new Set<string>();
    for (const entry of data.runs.values()) for (const run of entry.data?.runs || []) for (const who of [run.actor, run.triggeringActor]) if (who) seen.add(who);
    options = [...seen].sort((a, b) => a.localeCompare(b)).map(a => ({ value: a, label: a }));
  }
  const store = new FilterMenuStore(options);
  const title = ({ workflow: 'Filter by workflow', event: 'Filter by event', is: 'Filter by status', branch: 'Filter by branch', actor: 'Filter by actor' } as Record<string, string>)[key];
  let timer: ReturnType<typeof setTimeout> | null = null;
  let menu: HTMLElement | null = null;
  const onType = (text: string) => {
    if (key !== 'branch') { store.paint(options, text); return; }
    if (timer) clearTimeout(timer);
    timer = setTimeout(async () => {
      const refs = await actApi('getActionsRefs', controller.project.id, repo.path, actRemoteOpts(data, { query: text || null }));
      if (refs?.ok && menu?.isConnected) store.paint((refs.branches || []).map(b => ({ value: b, label: b })), text);
    }, 250);
  };
  menu = pageDeps.prOpenCheckMenu(button, 'act-filter-menu', (m: HTMLElement) => {
    mountIsland(m, <FilterMenu store={store} title={title} filterKey={key} currentValue={currentValue} onChoose={choose} onType={onType} />, { sync: true });
  }) ?? null;
  if (!menu) return;
  menu.querySelector<HTMLInputElement>('.act-menu-filter')?.focus();
  if (key === 'branch') {
    const refs = await actApi('getActionsRefs', controller.project.id, repo.path, actRemoteOpts(data, { query: null }));
    const field = menu.querySelector<HTMLInputElement>('.act-menu-filter');
    if (refs?.ok && menu.isConnected) { options = (refs.branches || []).map(b => ({ value: b, label: b })); store.paint(options, field?.value ?? ''); }
  }
}

// Used by the tab: a workflow's entry in the dispatch map.
export type { Entry, Page, DispatchForm };
export { actWorkflow };
