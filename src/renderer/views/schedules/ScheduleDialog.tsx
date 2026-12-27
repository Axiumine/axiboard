// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The dialog that creates or edits a scheduled task (the former schedules.js,
// showScheduleDialog), in React with the same markup, ids (sd-*) and flow.
// `schedule` set means edit; otherwise the place says where the new one goes:
// { projectId, trackId } or { cwd }. `project` is the tree node, for the track
// picker and the pause label.
//
// The form's own fields (name, prompt, time, minute, weekday, the toggles) are
// uncontrolled, read when saving, as the legacy dialog read them; what the
// dialog shows around them (presets, descriptions, the CLI list, the session
// settings state, the error) is React state.
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { ReactElement, RefObject } from 'react';
import type { HarnessAnswer } from '../../../common/ipc/p3-answers';
import { fieldsIn, present } from '../../../common/unknown-values';
import { mountIsland, unmountIsland } from '../../app/mount';
import { appendToPageBody } from '../../ui/overlay-target';
import { harnessLabel, shortProjectPath } from '../../ui/utils';
import { listenOnBothWindows } from '../sidebar/owner-document';
import { mountSessionConfigForm } from '../session-config-form/SessionConfigForm';
import { ScheduleConditionField, useScheduleCondition } from './ScheduleCondition';
import { CliField, ConfigModeField, NameField, PromptField, ToggleRow, TrackField, WhenField } from './ScheduleFields';
import { TemplateHead, useTemplates } from './TemplatePicker';
import { cliOptionList, defaultRunAt, localInput, readTiming } from './schedule-form';
import type { CliOption } from './schedule-form';
import * as SessionConfig from '../../../../shared/src/session-config';
import { describeNextRun, describeTiming, nextDueAt } from './schedule-time-globals';
import type { ScheduleTiming } from './schedule-time-globals';
import { deleteScheduleFlow, noNextRunLabel, refreshSchedules, scheduleLastRunLabel } from './schedules-model';
import type { Schedule, ScheduleProject } from './schedules-model';

export interface ScheduleDialogOptions {
  schedule?: Schedule | null;
  projectId?: string | null;
  trackId?: string | null;
  cwd?: string | null;
  project?: ScheduleProject | null;
  /** What a new schedule starts from, for the user to change. */
  draft?: Pick<Schedule, 'name' | 'prompt' | 'every'> | null;
}

type Configs = Record<string, Record<string, unknown>>;

interface ConfigForm {
  getOverrides(): Record<string, unknown>;
}

const messageOf = (err: unknown): string => {
  const { message } = fieldsIn(err);
  return message == null ? '' : String(message);
};

interface DialogProps extends ScheduleDialogOptions {
  /** What normalizeByCli made of the schedule's settings (made before the dialog opens, as legacy did). */
  initialConfigs: Configs;
  onClose: () => void;
}

/** The form's fields, read when saving. */
function useFieldRefs() {
  return {
    name: useRef<HTMLInputElement>(null),
    prompt: useRef<HTMLTextAreaElement>(null),
    track: useRef<HTMLSelectElement>(null),
    cli: useRef<HTMLSelectElement>(null),
    weekday: useRef<HTMLSelectElement>(null),
    time: useRef<HTMLInputElement>(null),
    minute: useRef<HTMLInputElement>(null),
    runAt: useRef<HTMLInputElement>(null),
    enabled: useRef<HTMLInputElement>(null),
    catchUp: useRef<HTMLInputElement>(null),
  };
}

type FieldRefs = ReturnType<typeof useFieldRefs>;

// --- The session settings ---

/** What the dialog holds of the session settings besides what it shows. */
function useConfigRefs(initialConfigs: Configs) {
  return {
    configs: useRef<Configs>(initialConfigs).current,
    form: useRef<ConfigForm | null>(null),
    runtime: useRef<string | null>(null),
    defaults: useRef<Record<string, unknown>>({}),
    version: useRef(0),
    request: useRef<Promise<void> | null>(null),
    ready: useRef(false),
    mode: useRef('defaults'),
    fields: useRef<HTMLDivElement>(null),
  };
}

/** What it shows of them. */
function useConfigView() {
  const [defaultsText, setDefaultsText] = useState('Loading folder defaults…');
  const [defaultsTitle, setDefaultsTitle] = useState<string | undefined>(undefined);
  const [mode, setMode] = useState('defaults');
  const [modeDisabled, setModeDisabled] = useState(true);
  const [fieldsHidden, setFieldsHidden] = useState(true);
  const [saveDisabled, setSaveDisabled] = useState(true);
  return { defaultsText, setDefaultsText, defaultsTitle, setDefaultsTitle, mode, setMode, modeDisabled, setModeDisabled, fieldsHidden, setFieldsHidden, saveDisabled, setSaveDisabled };
}

type ConfigRefs = ReturnType<typeof useConfigRefs>;
type ConfigView = ReturnType<typeof useConfigView>;

/** What a read of the session settings asks of the dialog. */
interface ConfigAsks {
  place(): object;
  cli(): string | null;
  closed(): boolean;
  showError(message: string): void;
}

function keepConfiguration(refs: ConfigRefs): void {
  if (refs.form.current && refs.mode.current === 'custom') refs.configs[present(refs.runtime.current, 'runtime')] = refs.form.current.getOverrides();
}

function renderConfiguration(refs: ConfigRefs, view: ConfigView): void {
  const fields = present(refs.fields.current, 'settings fields');
  const custom = refs.mode.current === 'custom';
  view.setFieldsHidden(!custom);
  refs.form.current = null;
  fields.replaceChildren();
  if (!custom) return;
  const { configs } = refs;
  const runtime = present(refs.runtime.current, 'runtime');
  if (!SessionConfig.own(configs, runtime)) configs[runtime] = {};
  refs.form.current = mountSessionConfigForm(fields, {
    runtime, defaults: refs.defaults.current, overrides: present(configs[runtime], 'settings'), inherit: true,
    onChange: values => { configs[runtime] = values; },
  });
}

function setModeBoth(refs: ConfigRefs, view: ConfigView, next: string): void {
  refs.mode.current = next;
  view.setMode(next);
}

/** The user's choice between the folder's defaults and settings of its own. */
function chooseMode(refs: ConfigRefs, view: ConfigView, value: string): void {
  setModeBoth(refs, view, value);
  if (value === 'defaults') delete refs.configs[present(refs.runtime.current, 'runtime')];
  renderConfiguration(refs, view);
}

function resetConfiguration(refs: ConfigRefs, view: ConfigView): void {
  refs.ready.current = false;
  refs.form.current = null;
  view.setFieldsHidden(true);
  view.setModeDisabled(true);
  view.setSaveDisabled(true);
  view.setDefaultsText('Loading folder defaults…');
}

type Folder = { runtime: string; projectPath: string; defaults: Record<string, unknown> };

function showConfiguration(refs: ConfigRefs, view: ConfigView, { runtime, projectPath, defaults }: Folder): void {
  refs.runtime.current = runtime;
  refs.defaults.current = defaults;
  const label = harnessLabel(runtime);
  view.setDefaultsText(`${label} defaults from ${projectPath}`);
  view.setDefaultsTitle(projectPath);
  setModeBoth(refs, view, SessionConfig.own(refs.configs, runtime) ? 'custom' : 'defaults');
  view.setModeDisabled(false);
  renderConfiguration(refs, view);
  refs.ready.current = true;
  view.setSaveDisabled(false);
}

async function refreshConfiguration(refs: ConfigRefs, view: ConfigView, asks: ConfigAsks): Promise<void> {
  keepConfiguration(refs);
  const version = ++refs.version.current;
  resetConfiguration(refs, view);
  const stale = () => version !== refs.version.current || asks.closed();
  try {
    const context = await window.api.getScheduleContext({ ...asks.place(), cli: asks.cli() });
    if (stale()) return;
    if (context?.error) { view.setDefaultsText('Could not load session settings'); asks.showError(context.error); return; }
    const defaults = await window.api.getEffectiveSettings(context.target.projectPath);
    if (stale()) return;
    showConfiguration(refs, view, { runtime: context.runtime || 'claude', projectPath: context.target.projectPath, defaults });
  } catch (err) {
    if (stale()) return;
    view.setDefaultsText('Could not load session settings');
    asks.showError(messageOf(err));
  }
}

// --- The CLI ---

function useCliList(schedule: Schedule | null, isProject: boolean, cliRef: RefObject<HTMLSelectElement | null>) {
  const [cliOptions, setCliOptions] = useState<CliOption[]>(() => cliOptionList([{ id: 'claude', label: 'Claude' }], isProject, schedule));
  const [cliValue, setCliValue] = useState(schedule?.cli || '');
  const renderCli = (harnesses: HarnessAnswer[]): void => {
    const selected = cliRef.current ? cliRef.current.value : (schedule?.cli || '');
    const options = cliOptionList(harnesses, isProject, schedule);
    setCliOptions(options);
    // A selected CLI that is gone leaves the select on its first row.
    setCliValue(options.some(o => o.id === selected) ? selected : '');
  };
  return { cliOptions, cliValue, setCliValue, renderCli };
}

// --- When ---

/** When a saved task runs next, with the timing as the fields say it now. */
function nextLabel(schedule: Schedule, timing: ScheduleTiming, every: string): string {
  const now = Date.now();
  const due = nextDueAt({ ...timing, lastRunAt: schedule.lastRunAt ?? null }, now);
  return due === null ? noNextRunLabel({ every, lastRunAt: schedule.lastRunAt ?? null }) : describeNextRun(due, now);
}

function useWhen(schedule: Schedule | null, draft: ScheduleDialogOptions['draft'], refs: FieldRefs) {
  const everyValue = useRef((schedule ?? draft)?.every || 'day');
  const [every, setEveryState] = useState(everyValue.current);
  const [said, setSaid] = useState({ desc: '', next: '' });
  const cron = schedule?.cron || null;

  const currentTiming = (everyNow: string = everyValue.current): ScheduleTiming => readTiming(everyNow, cron, {
    minute: refs.minute.current?.value, time: refs.time.current?.value, weekday: refs.weekday.current?.value, runAt: refs.runAt.current?.value,
  });

  const update = (everyNow: string = everyValue.current): void => {
    const timing = currentTiming(everyNow);
    setSaid({ desc: describeTiming(timing), next: schedule ? nextLabel(schedule, timing, everyNow) : '' });
  };

  const setEvery = (next: string): void => {
    everyValue.current = next;
    setEveryState(next);
    // A task that is due once should not be lost with the app closed: a new one asks to catch up.
    if (next === 'once' && !schedule && refs.catchUp.current) refs.catchUp.current.checked = true;
    update(next);
  };

  return { everyValue, every, said, cron, currentTiming, update, setEvery };
}

// --- The dialog ---

/** Where the task goes: the project and its track, or the folder. */
function placeOf({ schedule = null, projectId = null, cwd = null }: DialogProps, track: string | null) {
  const isProject = schedule ? !!schedule.projectId : !!projectId;
  if (isProject) return { projectId: schedule ? schedule.projectId : projectId, trackId: track };
  return { cwd: schedule ? schedule.cwd : cwd };
}

/** What the dialog holds: its fields, the session settings, the timing and the CLIs. */
function useScheduleParts(props: DialogProps) {
  const { schedule = null, projectId = null, draft = null, initialConfigs } = props;
  const isProject = schedule ? !!schedule.projectId : !!projectId;
  const refs = useFieldRefs();
  const config = useConfigRefs(initialConfigs);
  const view = useConfigView();
  const condition = useScheduleCondition(schedule);
  const closed = useRef(false);
  // Stops the key listener (on this document and the sidebar window's).
  const stopKeys = useRef<(() => void) | null>(null);
  const [error, setError] = useState<string | null>(null);
  const when = useWhen(schedule, draft, refs);
  const clis = useCliList(schedule, isProject, refs.cli);

  const placeNow = () => placeOf(props, refs.track.current?.value || null);
  const cliNow = () => refs.cli.current?.value || null;
  const checkPlace = () => ({ ...placeNow(), cli: cliNow(), scheduleId: schedule?.id ?? null });
  const asks: ConfigAsks = { place: placeNow, cli: cliNow, closed: () => closed.current, showError: setError };
  // Another track or CLI may mean another folder: a test made before says nothing of it.
  const reload = (): void => { condition.forget(); config.request.current = refreshConfiguration(config, view, asks); };

  return { isProject, refs, config, view, condition, closed, stopKeys, error, setError, when, clis, checkPlace, reload };
}

type Parts = ReturnType<typeof useScheduleParts>;

/** What createSchedule or updateSchedule gets, but for where a new one goes. */
function patchOf({ refs, config, isProject }: Parts, timing: ScheduleTiming, wanted: object): Record<string, unknown> {
  const patch: Record<string, unknown> = {
    name: refs.name.current?.value,
    prompt: refs.prompt.current?.value,
    ...timing,
    cli: refs.cli.current?.value || null,
    sessionConfig: config.configs,
    enabled: refs.enabled.current?.checked,
    catchUp: refs.catchUp.current?.checked,
    ...wanted,
  };
  if (isProject) patch.trackId = refs.track.current?.value || null;
  return patch;
}

function send({ schedule = null, projectId = null, cwd = null }: DialogProps, { isProject }: Parts, patch: Record<string, unknown>) {
  if (schedule) return window.api.updateSchedule(schedule.id, patch);
  return window.api.createSchedule(isProject ? { ...patch, projectId } : { ...patch, cwd });
}

/** Saves what the fields say, then closes; what is refused is shown. */
async function save(props: DialogProps, parts: Parts, checking: () => boolean, close: () => void): Promise<void> {
  const { config, condition, when } = parts;
  await config.request.current;
  if (parts.closed.current || !config.ready.current || checking()) return;
  try { keepConfiguration(config); } catch (err) { parts.setError(messageOf(err)); return; }
  const timing = when.currentTiming();
  const wanted = condition.forSave(when.everyValue.current);
  if (wanted.error !== undefined) { parts.setError(wanted.error); return; }
  const result = await send(props, parts, patchOf(parts, timing, wanted.patch));
  if (result?.error) { parts.setError(result.error); return; }
  close();
  await refreshSchedules();
}

/** Escape and Cmd/Ctrl+Enter, on the document as legacy did (the latest closures through the ref). */
function useKeyHandler(saveNow: () => Promise<void>, close: () => void) {
  const saveRef = useRef(saveNow);
  saveRef.current = saveNow;
  const closeRef = useRef(close);
  closeRef.current = close;
  return useRef((e: KeyboardEvent): void => {
    if (e.key === 'Escape') { e.stopPropagation(); closeRef.current(); }
    if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) void saveRef.current();
  });
}

/** The dialog's first moves, once (a second mount of a strict-mode check starts nothing new). */
function useOpening({ refs, when, clis, closed, stopKeys, reload }: Parts, keyHandler: RefObject<(e: KeyboardEvent) => void>): void {
  const started = useRef(false);
  useLayoutEffect(() => { when.update(); }, []);
  useEffect(() => {
    if (!started.current) {
      started.current = true;
      window.api.getHarnesses().then((list: HarnessAnswer[] | null | undefined) => { if (!closed.current) clis.renderCli((list || []).filter(h => h.enabled)); }).catch(() => {});
      reload();
    }
    const handler = keyHandler.current;
    stopKeys.current = listenOnBothWindows('document', 'keydown', handler);
    const timer = setTimeout(() => refs.name.current?.focus(), 0);
    return () => { stopKeys.current?.(); clearTimeout(timer); };
  }, []);
}

function useScheduleDialog(props: DialogProps) {
  const { schedule = null, draft = null, onClose } = props;
  const parts = useScheduleParts(props);
  const { refs, when, condition } = parts;
  const templates = useTemplates(!schedule && !draft, { name: refs.name, prompt: refs.prompt, time: refs.time, minute: refs.minute, every: when.everyValue, setEvery: when.setEvery }, condition, parts.checkPlace);

  const close = (): void => {
    if (parts.closed.current) return;
    parts.closed.current = true;
    parts.config.version.current++;
    parts.stopKeys.current?.();
    onClose();
  };
  const saveNow = () => save(props, parts, () => templates.checking, close);
  useOpening(parts, useKeyHandler(saveNow, close));

  return { ...parts, templates, close, save: saveNow };
}

type Dialog = ReturnType<typeof useScheduleDialog>;

/** What the title says the task is for. */
function whereOf({ schedule = null, cwd = null, project = null }: DialogProps, d: Dialog): string | undefined {
  return d.isProject
    ? (project ? project.name : 'this project')
    : shortProjectPath(schedule ? schedule.cwd : cwd);
}

/** The track the task belongs to, in a project. */
function trackField({ schedule = null, trackId = null, project = null }: DialogProps, d: Dialog): ReactElement | false {
  const tracks = (project?.tracks || []).filter(t => t.status !== 'done' || t.id === schedule?.trackId);
  const selected = (schedule ? schedule.trackId : trackId) || '';
  return d.isProject && <TrackField trackRef={d.refs.track} tracks={tracks} selected={selected} onChange={() => { d.reload(); d.templates.again(); }} />;
}

/** The title, the name and the track. */
function headFields(props: DialogProps, d: Dialog): ReactElement {
  const { schedule = null, draft = null } = props;
  return (
    <>
      <TemplateHead templates={d.templates} title={`${schedule ? 'Edit scheduled task' : 'New scheduled task'} — ${whereOf(props, d)}`} />
      <NameField inputRef={d.refs.name} value={(schedule ?? draft)?.name || ''} />
      {trackField(props, d)}
    </>
  );
}

/** When it runs, and whether only when something changed. */
function whenFields(schedule: Schedule | null, d: Dialog): ReactElement {
  const start = {
    weekday: schedule?.weekday ?? 1,
    atHour: schedule?.atHour ?? 9,
    atMinute: schedule?.atMinute ?? 0,
    runAt: schedule?.runAt ? localInput(Date.parse(schedule.runAt)) : defaultRunAt(),
  };
  return (
    <>
      <WhenField desc={d.when.said.desc} cron={d.when.cron} every={d.when.every} refs={d.refs} start={start} onPick={d.when.setEvery} onChange={() => d.when.update()} />
      <ScheduleConditionField run={d.condition} every={d.when.every} place={d.checkPlace} />
    </>
  );
}

/** The prompt, the CLI, the session settings and the switches. */
function sessionFields({ schedule = null, draft = null }: DialogProps, d: Dialog): ReactElement {
  const { view, config } = d;
  const help = schedule?.sourceFile ? 'Imported from a schedule file. The file stays the source of truth; this prompt only points at it.' : 'Sent as the first message of each session it starts. It runs without any history, so say everything.';
  return (
    <>
      <PromptField inputRef={d.refs.prompt} help={help} value={(schedule ?? draft)?.prompt || ''} onChange={d.templates.typed} />
      <CliField selectRef={d.refs.cli} value={d.clis.cliValue} options={d.clis.cliOptions} onChange={e => { d.clis.setCliValue(e.target.value); d.reload(); }} />
      <ConfigModeField text={view.defaultsText} title={view.defaultsTitle} mode={view.mode} disabled={view.modeDisabled} onChange={e => chooseMode(config, view, e.target.value)} />
      <div ref={config.fields} className="session-config-fields" id="sd-config-fields" hidden={view.fieldsHidden}></div>
      <ToggleRow label="On" help="Off keeps it here without firing" id="sd-enabled" inputRef={d.refs.enabled} checked={schedule ? !!schedule.enabled : true} />
      <ToggleRow label="Catch up on missed runs" help="If it was due while Axiboard was closed, run once at the next launch" id="sd-catchup" inputRef={d.refs.catchUp} checked={!!schedule?.catchUp} />
    </>
  );
}

/** The last and next run, the error and the buttons. */
function footer(schedule: Schedule | null, d: Dialog): ReactElement {
  return (
    <>
      {schedule && <div className="sd-runs mono">Last run: {scheduleLastRunLabel(schedule)} · Next run: <span id="sd-next">{d.when.said.next}</span></div>}
      <div className="sd-error" id="sd-error" hidden={d.error === null}>{d.error ?? ''}</div>
      <div className="new-session-actions">
        {schedule && <button type="button" className="sd-delete-btn" onClick={() => { d.close(); void deleteScheduleFlow(schedule); }}>Delete</button>}
        <span className="ws-flex"></span>
        <button type="button" className="new-session-cancel-btn" onClick={d.close}>Cancel</button>
        <button type="button" className="new-session-start-btn" disabled={d.view.saveDisabled || d.templates.checking} onClick={() => { void d.save(); }}>{schedule ? 'Save' : 'Create'}</button>
      </div>
    </>
  );
}

function ScheduleDialog(props: Readonly<DialogProps>): ReactElement {
  const d = useScheduleDialog(props);
  const schedule = props.schedule ?? null;
  return (
    <div className="new-session-overlay">
      <div className="new-session-dialog schedule-dialog" role="dialog" aria-modal="true">
        {headFields(props, d)}
        {whenFields(schedule, d)}
        {sessionFields(props, d)}
        {footer(schedule, d)}
      </div>
    </div>
  );
}

/** Open the dialog in the page's body, as legacy does; it removes itself when it closes. */
export function showScheduleDialog({ schedule = null, projectId = null, trackId = null, cwd = null, project = null, draft = null }: ScheduleDialogOptions = {}): void {
  // What the schedule's settings make of themselves is known before anything shows, as legacy did (it throws to the caller).
  const initialConfigs = SessionConfig.normalizeByCli(schedule?.sessionConfig || {}) as Configs;
  const container = document.createElement('div');
  // A container with no class: it stays in this page's body and brings nothing forward.
  appendToPageBody(container);
  const onClose = (): void => {
    unmountIsland(container);
    container.remove();
  };
  mountIsland(container, <ScheduleDialog schedule={schedule} projectId={projectId} trackId={trackId} cwd={cwd} project={project} draft={draft} initialConfigs={initialConfigs} onClose={onClose} />, { sync: true });
}
