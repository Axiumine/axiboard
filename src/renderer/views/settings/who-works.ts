// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What Settings › Agents › Who does the work knows (WhoWorksSection.tsx): the
// saved settings with the changes still being saved over them, what each CLI
// offers, and what a saved value can no longer do.
import * as React from 'react';
import { effortProblem, modelProblem, providerLabel, workPatch, type WorkChoice, type WorkRole } from '../../../../shared/src/settings-work';
import { cliChoices, workOptions, type CliChoices, type WorkOptions } from '../../../common/cli-choices';
import type { CodexModelAnswer } from '../../../common/ipc/types';
import { isList, saidBy } from '../../../common/unknown-values';
import { optionalApi } from '../../state/optional-api';
import { useIpcEvent } from '../../state/useIpcEvent';
import type { FieldState } from './field-state';

export type WorkSettings = Readonly<Record<string, unknown>>;
export interface ListedHarness { id: string; label: string; enabled: boolean }
/** Saves a change of some settings; its outcome shows beside the setting `slot`. */
export type SaveWork = (slot: string, patch: WorkSettings) => void;

/** The settings of the page, followed when they change elsewhere, and what saves a change: it shows at once, and goes back if it is refused. */
export function useWorkSettings(initial: WorkSettings, fields: FieldState): { values: WorkSettings; save: SaveWork } {
  const [saved, setSaved] = React.useState(initial);
  const [asked, setAsked] = React.useState<WorkSettings>({});
  const last = React.useRef(0);
  useIpcEvent(optionalApi()?.onGlobalSettingsChanged, ({ settings }) => { if (settings) setSaved(settings); });
  const values = { ...saved, ...asked };
  const send = async (slot: string, patch: WorkSettings): Promise<void> => {
    const turn = ++last.current;
    setAsked(before => ({ ...before, ...patch }));
    const answer = await window.api.patchSetting('global', patch).catch((err: unknown) => ({ ok: false, settings: {}, error: saidBy(err) }));
    if (answer?.ok) setSaved(answer.settings);
    // Of several changes on their way, the last one ends the wait of them all.
    if (turn === last.current) setAsked({});
    if (answer?.ok) fields.noteSaved(slot);
    else fields.noteError(slot, answer?.error ?? 'Not saved');
  };
  const save: SaveWork = (slot, patch) => {
    const settled = workPatch(values, patch);
    if (settled.ok) void send(slot, settled.patch);
    else fields.noteError(slot, settled.error);
  };
  return { values, save };
}

/** The CLIs with what can be chosen for each: Codex's models are read once, and a CLI is off as soon as the settings say so. */
export function useCliChoices(harnesses: readonly ListedHarness[], values: WorkSettings): CliChoices[] {
  const [models, setModels] = React.useState<CodexModelAnswer[]>([]);
  React.useEffect(() => {
    let isShown = true;
    // Without the list, a model of Codex can still be written.
    void Promise.resolve(optionalApi()?.getCodexModels?.()).then((list) => { if (isShown && isList(list)) setModels(list); }).catch(() => undefined);
    return () => { isShown = false; };
  }, []);
  const { disabledHarnesses: off } = values;
  return cliChoices(harnesses.map(({ id, enabled }) => ({ id, enabled: isList(off) ? !off.includes(id) : enabled })), models);
}

export const isOff = (clis: readonly CliChoices[], provider: string): boolean => clis.some(({ cli, on }) => cli === provider && !on);

/** What the CLI's own list, as it is now, says of a model and an effort that can be written so. */
function notListed({ provider, model, effort }: WorkChoice, { models, efforts }: WorkOptions): string[] {
  if (provider !== 'codex' || !models.length || !model) return [];
  if (!models.includes(model)) return [`Codex does not list the model “${model}” now. It is used as it is written.`];
  return effort && !efforts?.includes(effort) ? [`${model} does not list the effort “${effort}” now. Choose another one if its sessions do not answer.`] : [];
}

/** What the user must know of a role's saved choice, a line each. */
export function problemsOf(role: WorkRole, choice: WorkChoice, clis: readonly CliChoices[]): string[] {
  const { provider, model } = choice;
  if (!provider) return [];
  if (isOff(clis, provider)) {
    return [`${providerLabel(provider)} is turned off in CLI Agents, so it is not used${role === 'workSessions' ? ': sessions start with the settings of their folder' : ''}.`];
  }
  const broken = [modelProblem(choice), effortProblem(choice)].flatMap(problem => (problem ? [`${problem} The default one is used.`] : []));
  return broken.length ? broken : notListed(choice, workOptions(clis, provider, model));
}
