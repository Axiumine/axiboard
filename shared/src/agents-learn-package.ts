// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The words of the export and import of an agent, for the desktop and the phone, and the size a subagent file may have.

import { AGENT_INSTRUCTIONS_MAX } from './agent-profile';

/** A subagent file holds the instructions and little more. */
const SUBAGENT_MOST_BYTES = AGENT_INSTRUCTIONS_MAX * 4 + 8000;

const PACKAGE_WORDS = {
  includeMemory: 'Include the memory that holds everywhere',
  scope: 'What goes in the folder',
  share: 'A copy to share',
  shareNote: 'Its instructions, skills and actions. Paths, addresses, emails and secrets are taken out.',
  whole: 'All of it, to bring it back somewhere else',
  wholeNote: 'Everything it is and has learnt: its settings, skills, every memory, those of a project too, and the history of its instructions. Only secrets are taken out: keep it for yourself.',
  asItWas: 'Bring it back as it was',
  asItWasNote: 'Approved, with its skills on and its memories in use, as when it was exported. Tick it only for a folder you exported yourself.',
  reading: 'Reading…',
  takenOut: 'Taken out',
  nothingTaken: 'No secret, path or address was found. Read the files before you share them.',
  nothingSecret: 'No secret was found.',
  leftOut: 'Not in the folder',
  importTitle: 'Import an agent or a subagent',
  importButton: 'Import',
  chooseFolder: 'Choose an exported agent’s folder…',
  chooseFile: 'Choose a subagent file…',
  ofProject: 'Or a subagent of a project…',
  noSubagent: 'No subagent found in .claude/agents of this project.',
  warnings: 'Look at this before approving',
  notes: 'Notes',
  arrives: 'It comes not approved and with no permissions of its own. Its skills are off and its memories wait for your yes.',
  another: 'Choose another',
} as const;

const exportTitle = (name: string): string => `Export "${name}"`;

const exportedText = (folder: string): string => `Exported to ${folder}`;

const removedLines = (removed: readonly { file: string; what: string; count: number }[]): string[] => removed.map(({ file, what, count }) => `${file}: ${what} (${count})`);

/** What an imported agent would run with, the CLI by its name. */
const importedRunsWith = (cli: string, { model, effort }: { model: string; effort: string }): string => [cli, model || 'default model', effort].filter(Boolean).join(' · ');

export { SUBAGENT_MOST_BYTES, PACKAGE_WORDS, exportTitle, exportedText, removedLines, importedRunsWith };
