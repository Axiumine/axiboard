// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Settings › CLIs & sessions › Who does the work: for each of two roles, a provider, a
// model and an effort. Their fields in the catalog (settings-model.ts), what is
// saved for a role, and what a save changes and refuses: a model and an effort
// belong to their provider, and go when it changes, whoever saves it.
// Shared with the phone app: no DOM, no Node.
import { CLAUDE_EFFORTS, CODEX_EFFORTS } from './session-config';
import type { FieldChoice } from './settings-choices';

/** Reasoning, and the sessions started for the user. Also how the keys of its fields start. */
type WorkRole = 'workReasoning' | 'workSessions';
type WorkCli = 'claude' | 'codex' | 'opencode';
/** What is saved for a role, as text; '' for what is not chosen. */
interface WorkChoice {
  provider: string;
  model: string;
  effort: string;
}
type WorkValues = Readonly<Record<string, unknown>>;
type WorkPatchResult = { ok: true; patch: Record<string, unknown> } | { ok: false; error: string };

/** A line of the section. As text, a model or an effort that no list has can be written. */
type WorkField = { key: string; tab: 'agents'; section: string; label: string; help: string; default: string; folder: false } & ({ kind: 'choice'; choices: FieldChoice[] } | { kind: 'text'; choices?: undefined; maxLength: number });

const SECTION = 'Who does the work';
const LOCAL: FieldChoice = { value: 'local', label: 'Local model' };
const CLIS: FieldChoice[] = [
  { value: 'claude', label: 'Claude Code' },
  { value: 'codex', label: 'Codex' },
  { value: 'opencode', label: 'OpenCode' },
];
const REASONING: FieldChoice[] = [LOCAL, ...CLIS];
const SESSIONS: FieldChoice[] = [{ value: '', label: 'Folder settings' }, ...CLIS];
const PROVIDERS: Readonly<Record<WorkRole, readonly FieldChoice[]>> = { workReasoning: REASONING, workSessions: SESSIONS };
const DEFAULT_PROVIDER: Readonly<Record<WorkRole, string>> = { workReasoning: 'local', workSessions: '' };

const WORK_FIELDS: readonly WorkField[] = [
  { key: 'workReasoningProvider', tab: 'agents', section: SECTION, kind: 'choice', label: 'Reasoning', choices: REASONING, help: 'Who thinks a task through and writes the plan you approve, with which model and effort. The local model runs on this computer.', default: 'local', folder: false },
  { key: 'workReasoningModel', tab: 'agents', section: SECTION, kind: 'text', label: 'Reasoning: model', help: 'As its CLI names it, or as Ollama does for the local model, such as qwen3.5:4b-q4_K_M. Blank: the default one.', default: '', folder: false, maxLength: 200 },
  { key: 'workReasoningEffort', tab: 'agents', section: SECTION, kind: 'text', label: 'Reasoning: effort', help: 'As its CLI names it, such as high. Blank: the default one. The local model takes none.', default: '', folder: false, maxLength: 64 },
  {
    key: 'workSessionsProvider',
    tab: 'agents',
    section: SECTION,
    kind: 'choice',
    label: 'Sessions started for you',
    choices: SESSIONS,
    help: 'Which CLI, model and effort a session gets when your voice or another session starts it without choosing. Folder settings: those of its folder, and the CLI of the session that starts it.',
    default: '',
    folder: false,
  },
  { key: 'workSessionsModel', tab: 'agents', section: SECTION, kind: 'text', label: 'Sessions started for you: model', help: "As the CLI chosen above names it. Blank: the one in the folder's settings, or the CLI's own.", default: '', folder: false, maxLength: 200 },
  { key: 'workSessionsEffort', tab: 'agents', section: SECTION, kind: 'text', label: 'Sessions started for you: effort', help: "As the CLI chosen above names it, such as high. Blank: the default of the model, or the one in the folder's settings when no model is chosen.", default: '', folder: false, maxLength: 64 },
];

const WORK_ROLES: readonly WorkRole[] = ['workReasoning', 'workSessions'];

// How a model and an effort can be written. OpenCode's model is
// "provider/model", and its effort one of that model's variants, which only
// its service lists.
const MODEL_NAME = /^[A-Za-z0-9][A-Za-z0-9._:/@[\]-]{0,199}$/;
const PROVIDER_MODEL = /^[^/]+\/.+$/;
const VARIANT_NAME = /^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/;
// The empty effort is the forms' "Default".
const namesOf = (efforts: readonly FieldChoice[]): string[] => efforts.flatMap(({ value }) => (value ? [value] : []));
/** The efforts a session can be started with; null when they depend on a model only the CLI knows. */
const CLI_EFFORTS: { readonly claude: readonly string[]; readonly codex: readonly string[]; readonly opencode: null } = { claude: namesOf(CLAUDE_EFFORTS), codex: namesOf(CODEX_EFFORTS), opencode: null };

const isWorkCli = (provider: string): provider is WorkCli => Object.hasOwn(CLI_EFFORTS, provider);
const textOf = (value: unknown): string => (typeof value === 'string' ? value : '');
const providerLabel = (provider: string): string => String(REASONING.find(({ value }) => value === provider)?.label);

/** What is saved for a role. A provider the role does not have counts for nothing, and so do its model and effort. */
function workChoice(role: WorkRole, values: WorkValues): WorkChoice {
  const provider = textOf(values[`${role}Provider`] ?? DEFAULT_PROVIDER[role]);
  if (!PROVIDERS[role].some(({ value }) => value === provider)) return { provider: DEFAULT_PROVIDER[role], model: '', effort: '' };
  return { provider, model: textOf(values[`${role}Model`]), effort: textOf(values[`${role}Effort`]) };
}

const NO_PROVIDER = 'Choose who does it first.';

/** Why a model cannot be used with its provider, or null. */
function modelProblem({ provider, model }: WorkChoice): string | null {
  if (!model) return null;
  if (!provider) return NO_PROVIDER;
  if (!MODEL_NAME.test(model)) return `“${model}” cannot be the name of a model.`;
  return provider === 'opencode' && !PROVIDER_MODEL.test(model) ? 'OpenCode names a model as provider/model.' : null;
}

/** Why an effort cannot be used with its provider and model, or null. */
function effortProblem({ provider, model, effort }: WorkChoice): string | null {
  if (!effort) return null;
  if (!provider) return NO_PROVIDER;
  if (!isWorkCli(provider)) return 'The local model takes no effort.';
  const known = CLI_EFFORTS[provider];
  if (known) return known.includes(effort) ? null : `The effort of ${providerLabel(provider)} is one of ${known.join(', ')}.`;
  if (!model) return 'Choose the model first: with OpenCode, an effort belongs to a model.';
  return VARIANT_NAME.test(effort) ? null : `“${effort}” cannot be the name of an effort.`;
}

/** What goes with the change of a role: the model and the effort of another provider, the effort of another model of OpenCode. */
function leftBehind(role: WorkRole, before: WorkChoice, after: WorkChoice): Record<string, string> {
  if (after.provider !== before.provider) return { [`${role}Model`]: '', [`${role}Effort`]: '' };
  return after.provider === 'opencode' && after.model !== before.model ? { [`${role}Effort`]: '' } : {};
}

/** A patch of the settings as it is saved over `current`: with what goes with its changes, or why it is refused. */
function workPatch(current: WorkValues, patch: WorkValues): WorkPatchResult {
  let settled: Record<string, unknown> = { ...patch };
  for (const role of WORK_ROLES) {
    if (!Object.keys(patch).some((key) => key.startsWith(role))) continue;
    settled = { ...leftBehind(role, workChoice(role, current), workChoice(role, { ...current, ...patch })), ...settled };
    const next = workChoice(role, { ...current, ...settled });
    // Only what the patch says: a value from before is mended one field at a time.
    const error = (settled[`${role}Model`] === undefined ? null : modelProblem(next)) ?? (settled[`${role}Effort`] === undefined ? null : effortProblem(next));
    if (error) return { ok: false, error };
  }
  return { ok: true, patch: settled };
}

export type { WorkChoice, WorkCli, WorkField, WorkPatchResult, WorkRole };

export { CLI_EFFORTS, MODEL_NAME, PROVIDER_MODEL, VARIANT_NAME, WORK_FIELDS, effortProblem, isWorkCli, modelProblem, providerLabel, workChoice, workPatch };
