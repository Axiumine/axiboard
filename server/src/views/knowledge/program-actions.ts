// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What picking a row of the program's page does.
import type { Dialogs } from '../../ui/contract';
import type { Link } from '../../link/link';
import { agentsInstall, agentsPreview, chooseProgram, commitConfig, download, programChoices, restart } from './program';
import type { ConfigRow, ProgramAction } from './program';
import type { KnowledgeConfig } from '@axiboard/shared/remote/dto-review';

export interface Page {
  readonly link: Link;
  readonly dialogs: Dialogs;
}

const AGENTS_TITLE = 'Set up codebase-memory-mcp for your agents';
const AGENTS_INTRO = "codebase-memory-mcp's installer registers its MCP server with every coding agent it finds on the computer, and adds its skill, its hooks (context only: they never block a tool) and its graph agents. This is what it would change:";

async function choose({ link, dialogs }: Page): Promise<void> {
  const choices = await programChoices(link);
  if (!choices.length) {
    dialogs.notice('The computer has no codebase-memory-mcp.');
    return;
  }
  const picked = await dialogs.pick({ title: 'The program the computer runs', choices });
  if (picked !== null) await chooseProgram(link, picked);
}

/** Shows what the installer would change, then installs on a yes. */
async function setUpAgents({ link, dialogs }: Page): Promise<void> {
  const preview = await agentsPreview(link);
  if (!(await dialogs.confirm({ title: AGENTS_TITLE, text: `${AGENTS_INTRO}\n\n${preview}`, yes: 'Install' }))) return;
  await agentsInstall(link);
  dialogs.notice('codebase-memory-mcp is set up for your agents. Restart them to load it.');
}

export const PROGRAM_JOBS: Readonly<Record<ProgramAction, (page: Page) => Promise<void>>> = {
  download: ({ link }) => download(link),
  choose,
  default: ({ link }) => chooseProgram(link, ''),
  restart: ({ link }) => restart(link),
  agents: setUpAgents,
};

/** The new value of a setting: the other one of a switch, one picked of a list, or what is typed; null when left. */
async function asked(dialogs: Dialogs, row: ConfigRow): Promise<string | null> {
  if (row.control === 'switch') return String(row.value !== 'true');
  if (row.control === 'chips') return dialogs.pick({ title: row.id, choices: row.options.map((option) => ({ id: option, title: option })), initial: row.value });
  return dialogs.prompt({ title: row.id, label: [row.detail].join(''), initial: row.value });
}

export async function editSetting({ link, dialogs }: Page, config: KnowledgeConfig, row: ConfigRow): Promise<void> {
  const value = await asked(dialogs, row);
  if (value === null) return;
  const result = await commitConfig(link, config, row.id, value);
  if (result.error) dialogs.notice(result.error, 'error');
  else if (result.saved) dialogs.notice('Saved');
}
