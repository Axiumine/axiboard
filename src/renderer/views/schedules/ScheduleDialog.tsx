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
import { TemplateHead, useTemplates } from './TemplatePicker';
import * as SessionConfig from '../../../../shared/src/session-config';
import { describeNextRun, describeTiming, nextDueAt, presets, weekdays } from './schedule-time-globals';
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

interface CliOption {
  id: string;
  label: string;
}

const pad2 = (n: number): string => String(n).padStart(2, '0');

/** A date-time field's value ("2026-12-24T09:00", local time) for an instant. */
const localInput = (ms: number): string => {
  const d = new Date(ms);
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}T${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
};

/** The timing the form's fields say for a preset (the values are the fields' own text). */
function readTiming(every: string, cron: string | null, values: { minute: string | undefined; time: string | undefined; weekday: string | undefined; runAt: string | undefined }): ScheduleTiming {
  const t: ScheduleTiming = { every, atHour: null, atMinute: null, weekday: null, cron: null };
  if (every === 'cron') { t.cron = cron; return t; }
  if (every === 'once') {
    // The field holds local time; main keeps the instant.
    const at = Date.parse(String(values.runAt));
    t.runAt = Number.isFinite(at) ? new Date(at).toISOString() : null;
    return t;
  }
  if (every === 'hour') t.atMinute = Number(values.minute) || 0;
  if (['day', 'weekdays', 'week'].includes(every)) {
    const [h, m] = String(values.time || '09:00').split(':').map(Number);
    t.atHour = Number.isFinite(h) ? h as number : 9;
    t.atMinute = Number.isFinite(m) ? m as number : 0;
  }
  if (every === 'week') t.weekday = Number(values.weekday) || 0;
  return t;
}

/** What a new one-shot starts on: the next whole hour that is at least half an hour away. */
const defaultRunAt = (): string => {
  const hour = 60 * 60 * 1000;
  return localInput(Math.ceil((Date.now() + hour / 2) / hour) * hour);
};

const messageOf = (err: unknown): string => {
  const { message } = fieldsIn(err);
  return message == null ? '' : String(message);
};

interface DialogProps extends ScheduleDialogOptions {
  /** What normalizeByCli made of the schedule's settings (made before the dialog opens, as legacy did). */
  initialConfigs: Configs;
  onClose: () => void;
}

interface ToggleProps {
  readonly label: string;
  readonly help: string;
  readonly id: string;
  readonly inputRef: RefObject<HTMLInputElement | null>;
  readonly checked: boolean;
}

/** A row with a switch, read when saving. */
function ToggleRow({ label, help, id, inputRef, checked }: ToggleProps): ReactElement {
  return (
    <div className="settings-field">
      <div className="settings-field-info"><span className="settings-label">{label}</span><div className="settings-description">{help}</div></div>
      <div className="settings-field-control"><label className="settings-toggle"><input ref={inputRef} type="checkbox" id={id} defaultChecked={checked} /><span className="settings-toggle-slider"></span></label></div>
    </div>
  );
}

interface TrackFieldProps {
  readonly trackRef: RefObject<HTMLSelectElement | null>;
  readonly tracks: NonNullable<ScheduleProject['tracks']>;
  readonly selected: string;
  readonly onChange: () => void;
}

/** Which track of the project the task belongs to. */
function TrackField({ trackRef, tracks, selected, onChange }: TrackFieldProps): ReactElement {
  return (
    <div className="settings-field">
      <div className="settings-field-info"><span className="settings-label">Track</span><div className="settings-description">Sessions it starts land here and run where the track's sessions start</div></div>
      <div className="settings-field-control">
        <select ref={trackRef} className="settings-select" id="sd-track" defaultValue={selected || undefined} onChange={onChange}>
          <option value="">General</option>
          {tracks.map(t => <option key={t.id} value={t.id}>{t.name}</option>)}
        </select>
      </div>
    </div>
  );
}

function ScheduleDialog(props: DialogProps): ReactElement {
  const { schedule = null, projectId = null, trackId = null, cwd = null, project = null, draft = null, initialConfigs, onClose } = props;
  const editing = !!schedule;
  const isProject = editing ? !!schedule.projectId : !!projectId;
  const tracks = (project?.tracks || []).filter(t => t.status !== 'done' || t.id === schedule?.trackId);
  const fromFile = !!schedule?.sourceFile;
  const atHour = schedule?.atHour ?? 9;
  const atMinute = schedule?.atMinute ?? 0;
  const weekday = schedule?.weekday ?? 1;
  const cron = schedule?.cron || null;
  const runAtStart = schedule?.runAt ? localInput(Date.parse(schedule.runAt)) : defaultRunAt();

  // What the dialog holds besides what it shows.
  const configs = useRef<Configs>(initialConfigs).current;
  const configForm = useRef<ConfigForm | null>(null);
  const configRuntime = useRef<string | null>(null);
  const effectiveDefaults = useRef<Record<string, unknown>>({});
  const configVersion = useRef(0);
  const configRequest = useRef<Promise<void> | null>(null);
  const configReady = useRef(false);
  const modeValue = useRef('defaults');
  const everyValue = useRef((schedule ?? draft)?.every || 'day');
  const condition = useScheduleCondition(schedule);
  const closed = useRef(false);
  const started = useRef(false);

  // What it shows.
  const [every, setEveryState] = useState(everyValue.current);
  const [when, setWhen] = useState({ desc: '', next: '' });
  const [cliOptions, setCliOptions] = useState<CliOption[]>(() => cliOptionList([{ id: 'claude', label: 'Claude' }]));
  const [cliValue, setCliValue] = useState(schedule?.cli || '');
  const [defaultsText, setDefaultsText] = useState('Loading folder defaults…');
  const [defaultsTitle, setDefaultsTitle] = useState<string | undefined>(undefined);
  const [mode, setMode] = useState('defaults');
  const [modeDisabled, setModeDisabled] = useState(true);
  const [fieldsHidden, setFieldsHidden] = useState(true);
  const [saveDisabled, setSaveDisabled] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const nameRef = useRef<HTMLInputElement>(null);
  const promptRef = useRef<HTMLTextAreaElement>(null);
  const trackRef = useRef<HTMLSelectElement>(null);
  const cliRef = useRef<HTMLSelectElement>(null);
  const weekdayRef = useRef<HTMLSelectElement>(null);
  const timeRef = useRef<HTMLInputElement>(null);
  const minuteRef = useRef<HTMLInputElement>(null);
  const runAtRef = useRef<HTMLInputElement>(null);
  const enabledRef = useRef<HTMLInputElement>(null);
  const catchUpRef = useRef<HTMLInputElement>(null);
  const fieldsRef = useRef<HTMLDivElement>(null);

  // The CLI list comes from the harness registry, like the track row's does,
  // so a CLI added later appears here and one switched off in settings does
  // not. A schedule already naming a disabled one keeps it, visibly.
  function cliOptionList(harnesses: HarnessAnswer[]): CliOption[] {
    const options: CliOption[] = [{ id: '', label: isProject ? 'Track default' : 'Default (Claude)' }, ...harnesses.map(h => ({ id: h.id, label: h.label }))];
    if (schedule?.cli && !options.some(o => o.id === schedule.cli)) options.push({ id: schedule.cli, label: `${schedule.cli} (off in settings)` });
    return options;
  }

  const renderCli = (harnesses: HarnessAnswer[]): void => {
    const selected = cliRef.current ? cliRef.current.value : (schedule?.cli || '');
    const options = cliOptionList(harnesses);
    setCliOptions(options);
    // A selected CLI that is gone leaves the select on its first row.
    setCliValue(options.some(o => o.id === selected) ? selected : '');
  };

  const showError = (message: string): void => { setError(message); };

  const keepConfiguration = (): void => {
    if (configForm.current && modeValue.current === 'custom') configs[present(configRuntime.current, 'runtime')] = configForm.current.getOverrides();
  };

  const renderConfiguration = (): void => {
    const fields = present(fieldsRef.current, 'settings fields');
    const custom = modeValue.current === 'custom';
    setFieldsHidden(!custom);
    configForm.current = null;
    fields.replaceChildren();
    if (!custom) return;
    const runtime = present(configRuntime.current, 'runtime');
    if (!SessionConfig.own(configs, runtime)) configs[runtime] = {};
    configForm.current = mountSessionConfigForm(fields, {
      runtime, defaults: effectiveDefaults.current, overrides: present(configs[runtime], 'settings'), inherit: true,
      onChange: values => { configs[runtime] = values; },
    });
  };

  const setModeBoth = (next: string): void => { modeValue.current = next; setMode(next); };

  const placeNow = () => (isProject ? { projectId: editing ? schedule.projectId : projectId, trackId: trackRef.current?.value || null } : { cwd: editing ? schedule.cwd : cwd });
  const checkPlace = () => ({ ...placeNow(), cli: cliRef.current?.value || null, scheduleId: schedule?.id ?? null });

  async function refreshConfiguration(): Promise<void> {
    keepConfiguration();
    const version = ++configVersion.current;
    configReady.current = false;
    configForm.current = null;
    setFieldsHidden(true);
    setModeDisabled(true);
    setSaveDisabled(true);
    setDefaultsText('Loading folder defaults…');
    try {
      const context = await window.api.getScheduleContext({ ...placeNow(), cli: cliRef.current?.value || null });
      if (version !== configVersion.current || closed.current) return;
      if (context?.error) { setDefaultsText('Could not load session settings'); showError(context.error); return; }
      const defaults = await window.api.getEffectiveSettings(context.target.projectPath);
      if (version !== configVersion.current || closed.current) return;
      configRuntime.current = context.runtime || 'claude';
      effectiveDefaults.current = defaults;
      const label = harnessLabel(configRuntime.current);
      setDefaultsText(`${label} defaults from ${context.target.projectPath}`);
      setDefaultsTitle(context.target.projectPath);
      setModeBoth(SessionConfig.own(configs, configRuntime.current) ? 'custom' : 'defaults');
      setModeDisabled(false);
      renderConfiguration();
      configReady.current = true;
      setSaveDisabled(false);
    } catch (err) {
      if (version !== configVersion.current || closed.current) return;
      setDefaultsText('Could not load session settings');
      showError(messageOf(err));
    }
  }
  // Another track or CLI may mean another folder: a test made before says nothing of it.
  const reloadConfiguration = (): void => { condition.forget(); configRequest.current = refreshConfiguration(); };

  const currentTiming = (everyNow: string = everyValue.current): ScheduleTiming => readTiming(everyNow, cron, {
    minute: minuteRef.current?.value, time: timeRef.current?.value, weekday: weekdayRef.current?.value, runAt: runAtRef.current?.value,
  });

  const updateWhen = (everyNow: string = everyValue.current): void => {
    const timing = currentTiming(everyNow);
    let next = '';
    if (editing) {
      const now = Date.now();
      const due = nextDueAt({ ...timing, lastRunAt: schedule.lastRunAt ?? null }, now);
      next = due === null ? noNextRunLabel({ every: everyNow, lastRunAt: schedule.lastRunAt ?? null }) : describeNextRun(due, now);
    }
    setWhen({ desc: describeTiming(timing), next });
  };

  const setEvery = (next: string): void => {
    everyValue.current = next;
    setEveryState(next);
    // A task that is due once should not be lost with the app closed: a new one asks to catch up.
    if (next === 'once' && !editing && catchUpRef.current) catchUpRef.current.checked = true;
    updateWhen(next);
  };

  const templates = useTemplates(!editing && !draft, { name: nameRef, prompt: promptRef, time: timeRef, minute: minuteRef, every: everyValue, setEvery }, condition, checkPlace);

  const close = (): void => {
    if (closed.current) return;
    closed.current = true;
    configVersion.current++;
    stopKeys.current?.();
    onClose();
  };

  async function save(): Promise<void> {
    await configRequest.current;
    if (closed.current || !configReady.current || templates.checking) return;
    try { keepConfiguration(); } catch (err) { showError(messageOf(err)); return; }
    const timing = currentTiming();
    const wanted = condition.forSave(everyValue.current);
    if (wanted.error !== undefined) { showError(wanted.error); return; }
    const patch: Record<string, unknown> = {
      name: nameRef.current?.value,
      prompt: promptRef.current?.value,
      ...timing,
      cli: cliRef.current?.value || null,
      sessionConfig: configs,
      enabled: enabledRef.current?.checked,
      catchUp: catchUpRef.current?.checked,
      ...wanted.patch,
    };
    if (isProject) patch.trackId = trackRef.current?.value || null;
    let result: Awaited<ReturnType<typeof window.api.createSchedule>>;
    if (editing) result = await window.api.updateSchedule(schedule.id, patch);
    else result = await window.api.createSchedule(isProject ? { ...patch, projectId } : { ...patch, cwd });
    if (result?.error) { showError(result.error); return; }
    close();
    await refreshSchedules();
  }

  // Escape and Cmd/Ctrl+Enter, on the document as legacy did (the latest closures through the ref).
  const saveRef = useRef(save);
  saveRef.current = save;
  const closeRef = useRef(close);
  closeRef.current = close;
  // Stops the key listener (on this document and the sidebar window's).
  const stopKeys = useRef<(() => void) | null>(null);
  const keyHandler = useRef((e: KeyboardEvent): void => {
    if (e.key === 'Escape') { e.stopPropagation(); closeRef.current(); }
    if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) void saveRef.current();
  });

  // The dialog's first moves, once (a second mount of a strict-mode check starts nothing new).
  useLayoutEffect(() => { updateWhen(); }, []);
  useEffect(() => {
    if (!started.current) {
      started.current = true;
      window.api.getHarnesses().then((list: HarnessAnswer[] | null | undefined) => { if (!closed.current) renderCli((list || []).filter(h => h.enabled)); }).catch(() => {});
      reloadConfiguration();
    }
    const handler = keyHandler.current;
    stopKeys.current = listenOnBothWindows('document', 'keydown', handler);
    const timer = setTimeout(() => nameRef.current?.focus(), 0);
    return () => { stopKeys.current?.(); clearTimeout(timer); };
  }, []);

  const timeRowHidden = every === 'cron' || every === '15m' || every === '30m';
  const where = isProject
    ? (project ? project.name : 'this project')
    : shortProjectPath(editing ? schedule.cwd : cwd);
  const trackSelected = (editing ? schedule.trackId : trackId) || '';

  return (
    <div className="new-session-overlay">
      <div className="new-session-dialog schedule-dialog" role="dialog" aria-modal="true">
        <TemplateHead templates={templates} title={`${editing ? 'Edit scheduled task' : 'New scheduled task'} — ${where}`} />
        <div className="settings-field settings-field-wide">
          <div className="settings-field-info"><span className="settings-label">Name</span></div>
          <div className="settings-field-control"><input ref={nameRef} type="text" className="settings-input" id="sd-name" placeholder="e.g. Morning digest" defaultValue={(schedule ?? draft)?.name || ''} /></div>
        </div>
        {isProject && <TrackField trackRef={trackRef} tracks={tracks} selected={trackSelected} onChange={() => { reloadConfiguration(); templates.again(); }} />}
        <div className="settings-field settings-field-wide">
          <div className="settings-field-info"><span className="settings-label">When</span><div className="settings-description" id="sd-when-desc">{when.desc}</div></div>
          <div className="settings-field-control sd-when">
            <div className="sd-presets" id="sd-presets">
              {presets().map(p => (
                <button key={p.every} type="button" className={`permission-option sd-preset${every === p.every ? ' selected' : ''}`} data-every={p.every} onClick={() => setEvery(p.every)}>
                  <span className="perm-name">{p.label}</span>
                </button>
              ))}
              {every === 'cron' && (
                <div className="sd-cron-note">Keeps the file's timing: <strong>{describeTiming({ every: 'cron', cron })}</strong>. Pick a preset to replace it — there is no way back.</div>
              )}
            </div>
            <div className="sd-time-row" id="sd-time-row" hidden={timeRowHidden}>
              <label id="sd-weekday-wrap" hidden={every !== 'week'}>on <select ref={weekdayRef} className="settings-select" id="sd-weekday" defaultValue={String(weekday)} onChange={() => updateWhen()}>{weekdays().map((d, i) => <option key={d} value={i}>{d}</option>)}</select></label>
              <label id="sd-time-wrap" hidden={!['day', 'weekdays', 'week'].includes(every)}>at <input ref={timeRef} type="time" className="settings-input settings-input-compact sd-time" id="sd-time" defaultValue={`${pad2(atHour)}:${pad2(atMinute)}`} onInput={() => updateWhen()} /></label>
              <label id="sd-runat-wrap" hidden={every !== 'once'}>on <input ref={runAtRef} type="datetime-local" className="settings-input sd-runat" id="sd-runat" defaultValue={runAtStart} onInput={() => updateWhen()} /></label>
              <label id="sd-minute-wrap" hidden={every !== 'hour'}>at minute <input ref={minuteRef} type="number" min="0" max="59" className="settings-input settings-input-compact" id="sd-minute" defaultValue={atMinute} onInput={() => updateWhen()} /></label>
            </div>
          </div>
        </div>
        <ScheduleConditionField run={condition} every={every} place={checkPlace} />
        <div className="settings-field settings-field-wide">
          <div className="settings-field-info"><span className="settings-label">Prompt</span><div className="settings-description">{fromFile ? 'Imported from a schedule file. The file stays the source of truth; this prompt only points at it.' : 'Sent as the first message of each session it starts. It runs without any history, so say everything.'}</div></div>
          <div className="settings-field-control"><textarea ref={promptRef} className="settings-input sd-prompt" id="sd-prompt" rows={6} placeholder="What should the session do?" defaultValue={(schedule ?? draft)?.prompt || ''} onChange={templates.typed} /></div>
        </div>
        <div className="settings-field">
          <div className="settings-field-info"><span className="settings-label">CLI</span></div>
          <div className="settings-field-control">
            <select ref={cliRef} className="settings-select" id="sd-cli" value={cliValue} onChange={e => { setCliValue(e.target.value); reloadConfiguration(); }}>
              {cliOptions.map(o => <option key={o.id} value={o.id}>{o.label}</option>)}
            </select>
          </div>
        </div>
        <div className="settings-field settings-field-wide">
          <div className="settings-field-info"><span className="settings-label">Session Settings</span><div className="settings-description" id="sd-defaults-folder" title={defaultsTitle}>{defaultsText}</div></div>
          <div className="settings-field-control">
            <select
              className="settings-select" id="sd-config-mode" aria-label="Session settings" disabled={modeDisabled} value={mode}
              onChange={e => {
                setModeBoth(e.target.value);
                if (e.target.value === 'defaults') delete configs[present(configRuntime.current, 'runtime')];
                renderConfiguration();
              }}
            >
              <option value="defaults">Use folder defaults</option><option value="custom">Customize</option>
            </select>
          </div>
        </div>
        <div ref={fieldsRef} className="session-config-fields" id="sd-config-fields" hidden={fieldsHidden}></div>
        <ToggleRow label="On" help="Off keeps it here without firing" id="sd-enabled" inputRef={enabledRef} checked={schedule ? !!schedule.enabled : true} />
        <ToggleRow label="Catch up on missed runs" help="If it was due while Axiboard was closed, run once at the next launch" id="sd-catchup" inputRef={catchUpRef} checked={!!schedule?.catchUp} />
        {editing && <div className="sd-runs mono">Last run: {scheduleLastRunLabel(schedule)} · Next run: <span id="sd-next">{when.next}</span></div>}
        <div className="sd-error" id="sd-error" hidden={error === null}>{error ?? ''}</div>
        <div className="new-session-actions">
          {editing && <button type="button" className="sd-delete-btn" onClick={() => { close(); void deleteScheduleFlow(schedule); }}>Delete</button>}
          <span className="ws-flex"></span>
          <button type="button" className="new-session-cancel-btn" onClick={close}>Cancel</button>
          <button type="button" className="new-session-start-btn" disabled={saveDisabled || templates.checking} onClick={() => { void save(); }}>{editing ? 'Save' : 'Create'}</button>
        </div>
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
