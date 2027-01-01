// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What completes the message as it is written: the commands and skills of the session's CLI while it holds only one
// (`/comp`, `$dep` for a Codex skill), the agents it may call after an `@`, and the files of its folders after one.
import { applyMention, mentionSuggestions, typedMention, type MentionAgent } from '@axiboard/shared/agent-mentions';
import { AGENT_CLIS } from '@axiboard/shared/agent-profile';
import { cleanText, suggestionsFor, typedCommand, type CatalogCli, type CommandCatalog } from '@axiboard/shared/command-catalog-model';
import { matchFiles, type QuickOpenFile } from '@axiboard/shared/quick-open-match';
import { useLoaded } from '../../ui/hooks';
import { readCatalog } from '../agent-setup/catalog';

export interface Suggestion {
  readonly id: string;
  readonly label: string;
  readonly detail: string;
  /** The draft with it taken. */
  readonly apply: (draft: string) => string;
}

const MOST = 8;

/** What is typed of a file after an "@" at the end of the draft; null when nothing is. */
export function typedFile(text: string): string | null {
  const at = text.lastIndexOf('@');
  if (at < 0 || text.charAt(at - 1).trim()) return null;
  const typed = text.slice(at + 1);
  return typed && !/\s/.test(typed) ? typed : null;
}

const commandsFor = (catalog: CommandCatalog | null, text: string): Suggestion[] => suggestionsFor(catalog, text, { limit: Infinity }).map((entry) => ({ id: entry.id, label: entry.command, detail: entry.description, apply: () => cleanText(`${entry.command} `) }));

function agentsFor(agents: readonly MentionAgent[], text: string, runtime: string | null): Suggestion[] {
  const cli: CatalogCli = AGENT_CLIS.find((one) => one === runtime) ?? 'claude';
  return mentionSuggestions(agents, text, cli).map((entry) => ({ id: entry.id, label: entry.command, detail: entry.description, apply: (draft) => applyMention(draft, entry.command) }));
}

interface FolderFiles {
  readonly folder: string;
  readonly files: readonly string[];
}

/** A file of the session's own folder goes by its path there, one of another folder by its full path. */
function filesFor(listed: readonly FolderFiles[], typed: string, own: string): Suggestion[] {
  const all: QuickOpenFile[] = listed.flatMap(({ folder, files }) => files.map((rel) => ({ folder, rel })));
  return matchFiles(all, typed, MOST).map(({ folder, rel }) => {
    const name = folder === own ? rel : `${folder}/${rel}`;
    return { id: `file:${folder}/${rel}`, label: `@${name}`, detail: 'file', apply: (draft) => `${draft.slice(0, draft.lastIndexOf('@'))}@${name} ` };
  });
}

export interface Writing {
  readonly sessionId: string;
  readonly runtime: string | null;
  /** The session's folder first, then its project's. */
  readonly folders: readonly string[];
  readonly text: string;
  /** Suggestions are wanted: the box has the keyboard and Settings has them on. */
  readonly on: boolean;
}

/** The files of the folders that fit what is typed of one; their names are read while one is being typed. */
function useFileSuggestions(folders: readonly string[], typed: string | null): Suggestion[] {
  const naming = typed !== null;
  const names = useLoaded(`chat-names:${folders.join('\n')}:${naming}`, (link) => (naming ? link.computer('list-project-file-names', [...folders]) : Promise.resolve([])));
  const [own = ''] = folders;
  return typed === null ? [] : filesFor(names.data ?? [], typed, own);
}

export function useSuggestions({ sessionId, runtime, folders, text, on }: Writing): { readonly items: Suggestion[]; readonly agents: readonly MentionAgent[] } {
  const command = on && typedCommand(text) !== null;
  const file = on ? typedFile(text) : null;
  const catalog = useLoaded(`chat-catalog:${sessionId}:${command}`, (link) => (command && link.has('get-command-catalog') ? readCatalog(link, { sessionId, isTerminal: false, runtime }) : Promise.resolve(null)));
  // Read when the message names somebody: it is also told which agents they are when it is sent.
  const named = text.includes('@');
  const agents = useLoaded(`chat-agents:${sessionId}:${named}`, (link) => (named && link.has('get-session-agents') ? link.request('get-session-agents', sessionId) : Promise.resolve([])));
  const known = agents.data ?? [];
  const mentioned = on && typedMention(text) !== null ? agentsFor(known, text, runtime) : [];
  const files = useFileSuggestions(folders, file);
  const commands = command ? commandsFor(catalog.data ?? null, text) : [];
  return { items: [...mentioned, ...files, ...commands], agents: known };
}
