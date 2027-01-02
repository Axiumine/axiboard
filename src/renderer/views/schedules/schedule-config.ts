// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The session settings of the scheduled task dialog (ScheduleDialog.tsx): the folder's defaults or settings of the
// task's own, read again when the place or the CLI changes.
import { useRef, useState } from 'react';
import { fieldsIn, present, saidBy } from '../../../common/unknown-values';
import { harnessLabel } from '../../ui/utils';
import { mountSessionConfigForm } from '../session-config-form/SessionConfigForm';
import * as SessionConfig from '../../../../shared/src/session-config';

export type Configs = Record<string, Record<string, unknown>>;

interface ConfigForm {
  getOverrides(): Record<string, unknown>;
}

export const messageOf = (err: unknown): string => (fieldsIn(err).message == null ? '' : saidBy(err));

/** What the dialog holds of the session settings besides what it shows. */
export function useConfigRefs(initialConfigs: Configs) {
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

/** The CLI the task starts, and the options it gives it before an agent's: none while they are read. */
interface Effective {
  cli: string;
  options: Record<string, unknown>;
  /** What the task chose of its own, which goes over the agent's too. */
  own?: Record<string, unknown> | undefined;
}
const UNKNOWN: Effective = { cli: '', options: {} };

/** What it shows of them. */
export function useConfigView() {
  const [defaultsText, setDefaultsText] = useState('Loading folder defaults…');
  const [defaultsTitle, setDefaultsTitle] = useState<string | undefined>(undefined);
  const [mode, setMode] = useState('defaults');
  const [modeDisabled, setModeDisabled] = useState(true);
  const [fieldsHidden, setFieldsHidden] = useState(true);
  const [saveDisabled, setSaveDisabled] = useState(true);
  const [effective, setEffective] = useState(UNKNOWN);
  return { defaultsText, setDefaultsText, defaultsTitle, setDefaultsTitle, mode, setMode, modeDisabled, setModeDisabled, fieldsHidden, setFieldsHidden, saveDisabled, setSaveDisabled, effective, setEffective };
}

type ConfigRefs = ReturnType<typeof useConfigRefs>;
type ConfigView = ReturnType<typeof useConfigView>;

/** What a read of the session settings asks of the dialog. */
export interface ConfigAsks {
  place(): object;
  cli(): string | null;
  closed(): boolean;
  showError(message: string): void;
}

export function keepConfiguration(refs: ConfigRefs): void {
  if (refs.form.current && refs.mode.current === 'custom') refs.configs[present(refs.runtime.current, 'runtime')] = refs.form.current.getOverrides();
}

function showEffective(refs: ConfigRefs, view: ConfigView): void {
  const cli = present(refs.runtime.current, 'runtime');
  view.setEffective({ cli, options: SessionConfig.resolveOptions(cli, refs.defaults.current, refs.configs[cli]), own: refs.configs[cli] });
}

function renderConfiguration(refs: ConfigRefs, view: ConfigView): void {
  const fields = present(refs.fields.current, 'settings fields');
  const custom = refs.mode.current === 'custom';
  view.setFieldsHidden(!custom);
  refs.form.current = null;
  fields.replaceChildren();
  showEffective(refs, view);
  if (!custom) return;
  const { configs } = refs;
  const runtime = present(refs.runtime.current, 'runtime');
  if (!SessionConfig.own(configs, runtime)) configs[runtime] = {};
  refs.form.current = mountSessionConfigForm(fields, {
    runtime,
    defaults: refs.defaults.current,
    overrides: present(configs[runtime], 'settings'),
    inherit: true,
    onChange: (values) => {
      configs[runtime] = values;
      showEffective(refs, view);
    },
  });
}

function setModeBoth(refs: ConfigRefs, view: ConfigView, next: string): void {
  refs.mode.current = next;
  view.setMode(next);
}

/** The user's choice between the folder's defaults and settings of its own. */
export function chooseMode(refs: ConfigRefs, view: ConfigView, value: string): void {
  setModeBoth(refs, view, value);
  if (value === 'defaults') Reflect.deleteProperty(refs.configs, present(refs.runtime.current, 'runtime'));
  renderConfiguration(refs, view);
}

function resetConfiguration(refs: ConfigRefs, view: ConfigView): void {
  refs.ready.current = false;
  refs.form.current = null;
  view.setFieldsHidden(true);
  view.setModeDisabled(true);
  view.setSaveDisabled(true);
  view.setEffective(UNKNOWN);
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

export async function refreshConfiguration(refs: ConfigRefs, view: ConfigView, asks: ConfigAsks): Promise<void> {
  keepConfiguration(refs);
  const version = ++refs.version.current;
  resetConfiguration(refs, view);
  const stale = () => version !== refs.version.current || asks.closed();
  try {
    const context = await window.api.getScheduleContext({ ...asks.place(), cli: asks.cli() });
    if (stale()) return;
    if (context.error) {
      view.setDefaultsText('Could not load session settings');
      asks.showError(context.error);
      return;
    }
    const defaults = await window.api.getEffectiveSettings(context.target.projectPath);
    if (stale()) return;
    showConfiguration(refs, view, { runtime: context.runtime || 'claude', projectPath: context.target.projectPath, defaults });
  } catch (err) {
    if (stale()) return;
    view.setDefaultsText('Could not load session settings');
    asks.showError(messageOf(err));
  }
}
