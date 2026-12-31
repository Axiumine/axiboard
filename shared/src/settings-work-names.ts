// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Settings › CLIs & sessions › Who does the work, on the phone and in the terminal: what can be picked for a model or an
// effort, from the computer's own lists (cli-choices.ts). Any other name can still be written. No DOM, no Node.
import { workOptions } from './cli-choices';
import type { CliChoices, WorkOptions } from './cli-choices';
import { CODEX_EFFORTS } from './session-config';
import { workChoice } from './settings-work';
import { textOf } from './text-of';
import type { WorkRole } from './settings-work';
import type { SettingsField } from './settings-fields';
import type { GlobalSettingsInfo } from './remote/dto-review';

/** A name of a list; '' is the default one. */
interface WorkName {
  key: string;
  label: string;
}

const ROLES: readonly WorkRole[] = ['workReasoning', 'workSessions'];
const DEFAULT: WorkName = { key: '', label: 'Default' };
const effortLabel = (effort: string): string => CODEX_EFFORTS.find(({ value }) => value === effort)?.label ?? effort;

interface WorkPart {
  role: WorkRole;
  part: 'Model' | 'Effort';
  options: (model?: string) => WorkOptions;
}

function partOf({ key }: SettingsField, info: GlobalSettingsInfo, clis: readonly CliChoices[]): WorkPart | null {
  const role = ROLES.find((one) => key === `${one}Model` || key === `${one}Effort`);
  if (!role) return null;
  const choice = workChoice(role, { ...info.values });
  return { role, part: key === `${role}Model` ? 'Model' : 'Effort', options: (model = choice.model) => workOptions(clis, choice.provider, model) };
}

/** What can be picked for a model or an effort of its provider; none for another setting, or where the names are only the CLI's to know. */
function workNames(field: SettingsField, info: GlobalSettingsInfo, clis: readonly CliChoices[]): WorkName[] {
  const found = partOf(field, info, clis);
  if (!found) return [];
  const { models, efforts } = found.options();
  const names = found.part === 'Model' ? models.map((key) => ({ key, label: key })) : (efforts ?? []).map((key) => ({ key, label: effortLabel(key) }));
  return names.length ? [DEFAULT, ...names] : [];
}

/** The effort's setting, when the saved one is not among those of the model just chosen: it goes back to the default, as on the computer. */
function effortLeftBehind(field: SettingsField, model: string, info: GlobalSettingsInfo, clis: readonly CliChoices[]): string | null {
  const found = partOf(field, info, clis);
  if (found?.part !== 'Model') return null;
  const key = `${found.role}Effort`;
  const values: Readonly<Record<string, unknown>> = { ...info.values };
  const effort = textOf(values[key] ?? '');
  const { efforts } = found.options(model.trim());
  return effort && efforts && !efforts.includes(effort) ? key : null;
}

export type { WorkName };
export { workNames, effortLeftBehind };
