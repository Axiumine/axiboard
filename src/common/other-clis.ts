// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The CLIs of Settings › CLIs › Other CLIs: what the user says of one, its limits, and what the app says of them all.

import type { OtherCli } from '../../shared/src/other-cli';

/** One as the settings keep it: its command is a line of the user's shell, with its arguments. */
export interface SavedCli extends OtherCli {
  command: string;
}

/** What the user writes of one. */
export type CliSpec = Omit<SavedCli, 'id'>;

export type SavedAnswer = { id: string } | { error: string };

export const NAME_MAX = 40;
export const COMMAND_MAX = 1000;

export const START_ONLY = 'Start only';
export const START_ONLY_MEANS = 'Start only. Axiboard opens it in a terminal: no history, status, usage or Axiboard tools.';
/** Under the command's field. */
export const COMMAND_HELP = ['One line, as you would type it in your terminal. No keys or tokens here: put them in local.sh.', 'Axiboard adds no options and sets no permissions. This CLI follows its own settings.'];
/** Under the exit of one that failed. */
export const CHECK_COMMAND = 'Check the command in Settings › CLIs › Other CLIs.';
