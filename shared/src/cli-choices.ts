// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The models and the efforts of each CLI, for a session that is started: the
// one list that read_axiboard gives the agents (src/main/manage/app-parts.ts)
// and that Settings › CLIs & sessions offers the user, on the computer and on the phone.
// Shared with the phone app: no DOM, no Node.

import { fieldsFor } from './session-config';
import { CLI_EFFORTS } from './settings-work';

/** A CLI, as get-harnesses lists it. */
interface ListedCli {
  id: string;
  enabled: boolean;
}
/** A model of Codex, as get-codex-models lists it. */
interface ListedCodexModel {
  slug: string;
  efforts?: readonly string[];
  visible?: boolean;
}
interface CodexChoice {
  model: string;
  efforts: string[];
}

/** A CLI, and when it is on what can be chosen for it. OpenCode's models are known to its service alone. */
interface CliChoices {
  cli: string;
  on: boolean;
  models?: string[] | CodexChoice[];
  efforts?: string[];
}

const claudeEfforts = [...CLI_EFFORTS.claude];
const codexEfforts = [...CLI_EFFORTS.codex];

/** Every CLI with its choices. A model of Codex may list an effort that no session can be started with: it is left out. */
function cliChoices(clis: readonly ListedCli[], codexModels: readonly ListedCodexModel[]): CliChoices[] {
  const choices: Record<string, Pick<CliChoices, 'models' | 'efforts'>> = {
    claude: { models: fieldsFor('claude').flatMap(({ key, suggestions = [] }) => (key === 'model' ? suggestions : [])), efforts: claudeEfforts },
    codex: { models: codexModels.filter(({ visible }) => visible).map(({ slug, efforts = [] }) => ({ model: slug, efforts: efforts.filter((effort) => codexEfforts.includes(effort)) })) },
  };
  return clis.map(({ id, enabled }) => ({ cli: id, on: enabled, ...(enabled ? choices[id] : {}) }));
}

/** The choices with the models Ollama has on this computer among them, as those of the provider "local". */
const withLocalModels = (clis: readonly CliChoices[], models: readonly string[]): CliChoices[] => [...clis, { cli: 'local', on: true, models: [...models] }];

/** What the settings offer for a provider: names of models, and the efforts, null when they can only be written. */
interface WorkOptions {
  models: string[];
  efforts: string[] | null;
}

/** The models of a provider, and the efforts of `model`: all of the CLI's for a model that is not listed. */
function workOptions(clis: readonly CliChoices[], provider: string, model: string): WorkOptions {
  const listed = (clis.find(({ cli }) => cli === provider)?.models ?? []).map((one) => (typeof one === 'string' ? { model: one, efforts: [] } : one));
  const models = listed.map((one) => one.model);
  switch (provider) {
    case 'claude':
      return { models, efforts: claudeEfforts };
    case 'codex': {
      const own = listed.find((one) => one.model === model)?.efforts ?? [];
      return { models, efforts: own.length ? own : codexEfforts };
    }
    case 'opencode':
      return { models, efforts: null };
    // The local model, which takes no effort, and no provider at all.
    default:
      return { models, efforts: [] };
  }
}

export type { CliChoices, WorkOptions };
export { cliChoices, withLocalModels, workOptions };
