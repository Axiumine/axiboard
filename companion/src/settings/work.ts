// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { useQuery } from '@tanstack/react-query';

import { cliChoices, withLocalModels, workOptions, type CliChoices, type WorkOptions } from '@axiboard/shared/cli-choices';
import { CODEX_EFFORTS } from '@axiboard/shared/session-config';
import { workChoice, type WorkRole } from '@axiboard/shared/settings-work';
import { act } from '@/projects/queries';
import { useCapability, useConnection } from '@/store/connection';
import { useLocalModels } from './local-model';
import type { SettingsField } from './model';
import type { GlobalSettingsInfo } from './types';

// Agents › Who does the work: the models and the efforts to pick from, the
// computer's own lists (cli-choices.ts). Any other name can still be written.

type CodexModels = Parameters<typeof cliChoices>[1];
/** A name of a list; '' is the default one. */
export interface WorkName {
  key: string;
  label: string;
}

const WORK_FIELD = /^(workReasoning|workSessions)(Model|Effort)$/;
const DEFAULT: WorkName = { key: '', label: 'Default' };
const effortLabel = (effort: string): string => CODEX_EFFORTS.find(({ value }) => value === effort)?.label ?? effort;

/** The CLIs of the computer, and its local models, with what can be chosen for each. Without a list, a model can still be written. */
export function useCliChoices(info: GlobalSettingsInfo | undefined): CliChoices[] {
  const online = useConnection((s) => s.status.state === 'online');
  const isKnown = useCapability('get-codex-models');
  const { data } = useQuery({ queryKey: ['codex-models'], queryFn: () => act<CodexModels>('get-codex-models', []), enabled: online && isKnown && !!info, staleTime: 5 * 60_000 });
  const local = useLocalModels(!!info);
  if (!info) return [];
  const off = info.values.disabledHarnesses;
  const clis = cliChoices(
    info.options.harnesses.map(({ id }) => ({ id, enabled: !off.includes(id) })),
    Array.isArray(data) ? data : [],
  );
  return withLocalModels(
    clis,
    (local.data?.models ?? []).map(({ name }) => name),
  );
}

interface WorkPart {
  role: WorkRole;
  part: 'Model' | 'Effort';
  options: (model?: string) => WorkOptions;
}

function partOf({ key }: SettingsField, info: GlobalSettingsInfo, clis: readonly CliChoices[]): WorkPart | null {
  const [, role, part] = WORK_FIELD.exec(key) ?? [];
  if (!role) return null;
  const choice = workChoice(role as WorkRole, info.values as unknown as Record<string, unknown>);
  return { role: role as WorkRole, part: part as WorkPart['part'], options: (model = choice.model) => workOptions(clis, choice.provider, model) };
}

/** What can be picked for a model or an effort of its provider; none for another setting, or where the names are only the CLI's to know. */
export function workNames(field: SettingsField, info: GlobalSettingsInfo, clis: readonly CliChoices[]): WorkName[] {
  const found = partOf(field, info, clis);
  if (!found) return [];
  const { models, efforts } = found.options();
  const names = found.part === 'Model' ? models.map((key) => ({ key, label: key })) : (efforts ?? []).map((key) => ({ key, label: effortLabel(key) }));
  return names.length ? [DEFAULT, ...names] : [];
}

/** The effort's setting, when the saved one is not among those of the model just chosen: it goes back to the default, as on the computer. */
export function effortLeftBehind(field: SettingsField, model: string, info: GlobalSettingsInfo, clis: readonly CliChoices[]): string | null {
  const found = partOf(field, info, clis);
  if (found?.part !== 'Model') return null;
  const key = `${found.role}Effort`;
  const effort = String((info.values as unknown as Record<string, unknown>)[key] ?? '');
  const { efforts } = found.options(model.trim());
  return effort && efforts && !efforts.includes(effort) ? key : null;
}
