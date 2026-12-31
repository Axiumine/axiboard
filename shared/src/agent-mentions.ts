// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Naming one of Axiboard's agents with `@` in what is written to a session: the agents that complete `@rev`, the
// completion, the line added to a message that names one, and their tab in the Commands palette and sheet.
// Which agents a session can name is the desktop's to say (get-session-agents).
//
// Shared with the phone app (@axiboard/shared): no DOM, no Node.

import type { CatalogCli, CommandCatalog, CommandDoc } from './command-catalog-model';

/** An agent that a session may call, as a `@slug` names it. */
type MentionAgent = {
  slug: string;
  name: string;
  role: string;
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
function entryOf({ slug, name, role, area }: MentionAgent, cli: CatalogCli): CommandDoc {
  return { id: `${ENTRY_ID}${slug}`, cli, kind: 'agent', command: `@${slug}`, name: slug, description: role || name, source: 'axiboard', group: area ?? 'Your agents', inputArgs: '<task>', argsRequired: true };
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

/** A message that names agents, with a line that tells the CLI what they are; as it is when it names none. */
function withAgentRequests(text: string, slugs: readonly string[]): string {
  const named = [...(text || '').matchAll(MENTIONS)].map((match) => fold(String(match[1])));
  const asked = [...new Set(named)].filter((slug) => slugs.includes(slug));
  if (!asked.length) return text;
  const list = asked.map((slug) => `"${slug}"`).join(' and ');
  return `${text}\n(Axiboard ${asked.length > 1 ? 'agents' : 'agent'} ${list}: start_session with "agent" for work on files, agent_brief for short work of a subagent, ask_agent for a question. Pass all that is needed.)`;
}

/** The catalog of a session with the agents it can name, in their tab. A plain terminal names none. */
function withAgentEntries(catalog: CommandCatalog, agents: readonly MentionAgent[]): CommandCatalog {
  if (catalog.target !== 'agent' || !agents.length) return catalog;
  return { ...catalog, entries: [...catalog.entries, ...agents.map((agent) => entryOf(agent, catalog.cli))] };
}

export type { MentionAgent };
export { typedMention, isMentionEntry, mentionSuggestions, applyMention, withAgentRequests, withAgentEntries };
