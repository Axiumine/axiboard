// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Which CLI, model and effort a session gets when whoever starts it does not
// say (start_session, in session-starts.ts). In this order:
//
// 1. What the caller names always wins. A model named without a CLI is one of
//    the caller's own CLI. So is an effort named alone, when the CLI of the
//    user's choice is not known to have it.
// 2. The user's choice in Settings › CLIs & sessions › Who does the work, for the CLI it
//    was made for and no other. Its model and its effort go together: with
//    another model the caller names, neither is used.
// 3. The settings of the folder, and the CLI of the caller.
//
// Without a choice of the user, or with its CLI turned off, 1 and 3 alone.

import { CLI_EFFORTS, effortProblem, isWorkCli, modelProblem, workChoice, type WorkChoice } from '../../shared/src/settings-work';
import type { Cli } from './session-control-types';

/** Where each CLI's options keep the model and the effort, and its efforts. */
export const MODEL_OPTIONS: Record<Cli, { model: string; effort: string; efforts: readonly string[] | null }> = {
  claude: { model: 'model', effort: 'effort', efforts: CLI_EFFORTS.claude },
  codex: { model: 'codexModel', effort: 'codexEffort', efforts: CLI_EFFORTS.codex },
  opencode: { model: 'opencodeModel', effort: 'opencodeEffort', efforts: CLI_EFFORTS.opencode },
};

/** What the caller names. */
interface Named {
  cli?: Cli;
  model?: string;
  effort?: string;
}

/** The CLI, and the folder's settings with the user's choice over them. */
interface StartChoice<S> {
  cli: Cli;
  settings: S;
  /** The settings to start with when the CLI does not have the model or the effort of the choice: only OpenCode checks them first. */
  fallback?: S;
}

/** The user's choice for a CLI, without the names that no longer hold. */
function usableChoice(settings: object): (WorkChoice & { provider: Cli }) | null {
  const saved = workChoice('workSessions', { ...settings });
  const { provider } = saved;
  if (!isWorkCli(provider)) return null;
  const model = modelProblem(saved) ? '' : saved.model;
  return { provider, model, effort: effortProblem({ ...saved, model }) ? '' : saved.effort };
}

/** What the choice puts over the folder's settings, as options of its CLI. */
function optionsOf({ provider, model, effort }: WorkChoice & { provider: Cli }, named: string | undefined): Record<string, string> {
  const keys = MODEL_OPTIONS[provider];
  if (!model) return effort ? { [keys.effort]: effort } : {};
  return named === undefined || named === model ? { [keys.model]: model, [keys.effort]: effort } : {};
}

/** The CLI it starts with when the user has a choice: an effort the caller names alone moves to the chosen CLI only if that has it. */
function cliOf(named: Named, own: Cli, chosen: Cli): Cli {
  if (named.cli) return named.cli;
  if (named.model !== undefined) return own;
  return named.effort === undefined || MODEL_OPTIONS[chosen].efforts?.includes(named.effort) ? chosen : own;
}

/** `own` is the caller's CLI; `settings` are those of the folder the session starts in, where the choice is too. */
export function withStartChoice<S extends object>(named: Named, own: Cli, settings: S, isCliEnabled: (cli: string) => boolean): StartChoice<S> {
  const choice = usableChoice(settings);
  const before: StartChoice<S> = { cli: named.cli ?? own, settings };
  if (!choice || !isCliEnabled(choice.provider)) return before;
  const cli = cliOf(named, own, choice.provider);
  if (cli !== choice.provider) return before;
  const options = optionsOf(choice, named.model);
  if (!Object.keys(options).length) return { cli, settings };
  return { cli, settings: { ...settings, ...options }, ...(cli === 'opencode' && { fallback: settings }) };
}
