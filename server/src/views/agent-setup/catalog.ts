// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the command catalog asks of the engine (commands, skills, MCP servers of a session's CLI), and what a pick types.
import { withAgentEntries, type MentionAgent } from '@axiboard/shared/agent-mentions';
import type { CommandCatalog } from '@axiboard/shared/command-catalog-model';
import type { SkillUsageMap } from '../../../../src/common/ipc/commands-api';
import type { Link } from '../../link/link';
import { sendMessage } from '../../ui/prompt-waiting';
import { typedLine, typeInto, type Into, type Typist } from '../../ui/session-input';
import { sleep, type Wait } from '../installers/data';

export interface CatalogAsk {
  readonly sessionId: string;
  readonly isTerminal: boolean;
  /** The CLI picked for a plain terminal. */
  readonly cli?: string | null;
  /** The CLI of an agent's session, for one the engine has no row of yet. */
  readonly runtime?: string | null;
}

export function readCatalogClis(link: Link): Promise<string[]> {
  return link.has('get-command-catalog-clis') ? link.request('get-command-catalog-clis') : Promise.resolve([]);
}

export function readCatalog(link: Link, { sessionId, isTerminal, cli, runtime }: CatalogAsk): Promise<CommandCatalog | null> {
  const hint = { runtime: isTerminal ? 'terminal' : runtime || 'claude' };
  return link.request('get-command-catalog', sessionId, isTerminal && cli ? { cli, ...hint } : hint);
}

/** The agents and squads the session can name with `@`; none where they cannot be read, and the list opens without them. */
async function readMentions(link: Link, { sessionId, isTerminal }: CatalogAsk): Promise<readonly MentionAgent[]> {
  if (isTerminal || !link.has('get-session-agents')) return [];
  return link.request('get-session-agents', sessionId).catch(() => []);
}

/** The Commands view: the session's catalog with its agents and squads, as the desktop's palette. */
export async function readPalette(link: Link, asked: CatalogAsk): Promise<CommandCatalog | null> {
  const [catalog, agents] = await Promise.all([readCatalog(link, asked), readMentions(link, asked)]);
  return catalog && withAgentEntries(catalog, agents);
}

/** The use of the user's own skills and commands, with their files; null when the engine keeps none. */
export function readUsage(link: Link, sessionId: string, cli: string): Promise<SkillUsageMap | null> {
  return link.has('get-skill-usage') ? link.computer('get-skill-usage', sessionId, cli) : Promise.resolve(null);
}

/** Puts a command in the session's input, without Enter. False when the session holds it. */
export const insertCommand = (typist: Typist, into: Into, text: string): Promise<boolean> => typeInto(typist, into, (write) => write(text));

export const runEntry = (typist: Typist, into: Into, text: string, wait: Wait = sleep): Promise<boolean> => sendMessage(typist, into, typedLine(text), wait);
