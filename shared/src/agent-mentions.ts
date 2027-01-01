// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Naming one of Axiboard's agents, or a squad of them, with `@` in what is written to a session: those that complete
// `@rev`, the completion, the line added to a message that names one, and their tab in the Commands palette and sheet.
// Which agents a session can name is the desktop's to say (get-session-agents).
//
// Shared with the phone app (@axiboard/shared): no DOM, no Node.

import type { CatalogCli, CommandCatalog, CommandDoc } from './command-catalog-model';

/** An agent or a squad that a session may call, as a `@slug` names it. */
type MentionAgent = {
  slug: string;
  name: string;
  /** What it is for. */
  role: string;
  isSquad?: boolean;
  /** The name of its area, for a ready agent of the catalog. */
  area?: string;
};

// The mention being typed at the end: `@`, or `@rev` after a space. A path (@src/x, @a.md) is none.
const TYPED_MENTION = /(?:^|\s)@([a-z0-9-]*)$/i;
// A mention in a text: `@slug` alone, never a part of a path or of an address.
const MENTIONS = /(?<![^\s(])@([a-z0-9-]+)(?![\w/\\-]|\.\w)/gi;
/** What an id of these entries starts with. */
const ENTRY_ID = 'axiboard-agent:';

const fold = (value: string): string => value.toLowerCase();

/** What is typed of a mention at the end of the text, without its `@`; null when none is. */
function typedMention(text: string): string | null {
  return TYPED_MENTION.exec(text || '')?.[1] ?? null;
}

/** An agent as an entry of a list of commands: it is inserted, and what it should do is written after it. */
function entryOf({ slug, name, role, area, isSquad }: MentionAgent, cli: CatalogCli): CommandDoc {
  const group = isSquad ? 'Squads' : (area ?? 'Your agents');
  return { id: `${ENTRY_ID}${slug}`, cli, kind: 'agent', command: `@${slug}`, name: slug, description: role || name, source: 'axiboard', group, inputArgs: '<task>', argsRequired: true };
}

const isMentionEntry = ({ id }: Pick<CommandDoc, 'id'>): boolean => id.startsWith(ENTRY_ID);

/** 0 when the slug or the name starts with what is typed, 1 when another word of theirs does, -1 when none does. */
function rankOf({ slug, name }: MentionAgent, typed: string): number {
  const names = [fold(slug), fold(name)];
  if (names.some((one) => one.startsWith(typed))) return 0;
  return names.some((one) => one.split(/[\s-]+/).some((word) => word.startsWith(typed))) ? 1 : -1;
}

/** The agents that complete the mention, the best first. */
function mentionSuggestions(agents: readonly MentionAgent[], text: string, cli: CatalogCli): CommandDoc[] {
  const typed = typedMention(text);
  if (typed === null) return [];
  const ranked = agents.map((agent) => ({ agent, rank: rankOf(agent, fold(typed)) })).filter(({ rank }) => rank >= 0);
  ranked.sort((a, b) => a.rank - b.rank);
  return ranked.map(({ agent }) => entryOf(agent, cli));
}

/** The draft with the mention being typed completed by `command` (`@slug`) and a space. */
function applyMention(draft: string, command: string): string {
  return draft.replace(/@[a-z0-9-]*$/i, () => `${command} `);
}

/** What the CLI is told of the ones that are named, or nothing. */
function requestOf(what: string, slugs: readonly string[], how: string): string {
  if (!slugs.length) return '';
  const list = slugs.map((slug) => `"${slug}"`).join(' and ');
  return `\n(Axiboard ${what}${slugs.length > 1 ? 's' : ''} ${list}: ${how})`;
}

/** A message that names agents or squads, with a line that tells the CLI what they are; as it is when it names none. */
function withAgentRequests(text: string, known: readonly Pick<MentionAgent, 'slug' | 'isSquad'>[]): string {
  const named = [...(text || '').matchAll(MENTIONS)].map((match) => fold(String(match[1])));
  const asked = [...new Set(named)].flatMap((slug) => known.find((one) => one.slug === slug) ?? []);
  if (!asked.length) return text;
  const slugsOf = (isSquad: boolean): string[] => asked.filter((one) => !!one.isSquad === isSquad).map(({ slug }) => slug);
  const agents = requestOf('agent', slugsOf(false), 'start_session with "agent" for work on files, agent_brief for short work of a subagent, ask_agent for a question. Pass all that is needed.');
  return `${text}${agents}${requestOf('squad', slugsOf(true), 'call list_agents with "squad" to get its members and how they work, then lead it yourself.')}`;
}

/** The catalog of a session with the agents it can name, in their tab. A plain terminal names none. */
function withAgentEntries(catalog: CommandCatalog, agents: readonly MentionAgent[]): CommandCatalog {
  if (catalog.target !== 'agent' || !agents.length) return catalog;
  return { ...catalog, entries: [...catalog.entries, ...agents.map((agent) => entryOf(agent, catalog.cli))] };
}

export type { MentionAgent };
export { typedMention, isMentionEntry, mentionSuggestions, applyMention, withAgentRequests, withAgentEntries };
