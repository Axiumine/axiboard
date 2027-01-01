// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Going from a symbol to the others it is tied to, by the desktop editor's rules: the language server answers when it
// can, else the code graph (codebase-memory-mcp). On the definition itself, its usages.
import { lspPlaces } from '@axiboard/shared/lsp-places';
import { positionAt } from '@axiboard/shared/text-edits';
import type { Link } from '../../link/link';
import type { LspClient } from './code-client';
import { wordAt } from './editor-lines';
import { pathOfUri } from './code-uri';

export type Relation = 'usages' | 'implementations' | 'type' | 'supers';

/** A place to go to: line and character from 0, with what a list says of it. */
export interface Place {
  readonly file: string;
  readonly line: number;
  readonly character: number;
  readonly name?: string | undefined;
  /** Its line. */
  readonly text?: string | undefined;
}

interface Found {
  readonly places: readonly Place[];
  readonly more: boolean;
  /** What to say when there is none. */
  readonly why: string;
}

/** What a question is about: the file, its text as it is now, and the server when one is joined. */
export interface Asked {
  readonly link: Link;
  readonly path: string;
  readonly text: string;
  readonly cursor: number;
  readonly joined: { readonly client: LspClient; readonly uri: string } | null;
}

const NOT_INDEXED = 'Not in the code graph: index the project in Node Knowledge';
const NO_NAME = 'No name under the cursor';

/** How each is asked of a server (which has no request for what a symbol implements), and what the editor says. */
export const RELATIONS: Readonly<Record<Relation, { server?: string; capability?: string; title: string; none: string }>> = {
  usages: { server: 'references', capability: 'referencesProvider', title: 'Usages', none: 'No usages found' },
  implementations: { server: 'implementation', capability: 'implementationProvider', title: 'Implementations', none: 'No implementation found' },
  type: { server: 'typeDefinition', capability: 'typeDefinitionProvider', title: 'Type declarations', none: 'No type declaration found (it needs a language server)' },
  supers: { title: 'Implemented or extended', none: 'It implements or extends nothing' },
};

/** The name at the cursor, and the 1-based line it is on. */
function symbolAt({ text, cursor }: Asked): { word: string; line: number } | null {
  const range = wordAt(text, cursor);
  return range ? { word: text.slice(range.from, range.to), line: positionAt(text, range.from).line + 1 } : null;
}

/** What the server says for `method` at the cursor, or null when it cannot say. */
async function fromServer(asked: Asked, capability: string, method: string, extra: Record<string, unknown> = {}): Promise<Place[] | null> {
  const { joined, text, cursor } = asked;
  if (!joined?.client.capabilities()[capability]) return null;
  const params = { textDocument: { uri: joined.uri }, position: positionAt(text, cursor), ...extra };
  try {
    const answer = await joined.client.request(method, params);
    return lspPlaces(answer, pathOfUri).filter((place) => place.file);
  } catch {
    return null;
  }
}

/** A place of the code graph, which counts from 1. */
const graphPlace = (one: { file: string; line: number; column?: number | undefined; name?: string | undefined; text?: string | undefined }): Place => ({
  file: one.file,
  line: Math.max(0, one.line - 1),
  character: Math.max(0, (one.column ?? 1) - 1),
  name: one.name,
  text: one.text,
});

async function graphDefinition(asked: Asked, server: Place[] | null): Promise<Found> {
  const symbol = symbolAt(asked);
  if (!symbol) return { places: [], more: false, why: NO_NAME };
  const answer = await asked.link.computer('editor-find-definition', asked.path, symbol.word);
  if (!answer || answer.error) {
    const said = answer?.error === 'not-indexed' ? NOT_INDEXED : answer?.message;
    // A server that looked and found nothing is believed.
    return { places: [], more: false, why: (server ? '' : said) || 'No definition found' };
  }
  return { places: answer.locations.map(graphPlace), more: false, why: 'No definition found' };
}

export async function definitionPlaces(asked: Asked): Promise<Found> {
  const server = await fromServer(asked, 'definitionProvider', 'textDocument/definition');
  return server?.length ? { places: server, more: false, why: '' } : graphDefinition(asked, server);
}

function askGraph(asked: Asked, relation: 'usages' | 'implementations' | 'supers', symbol: { word: string; line: number }) {
  const { link, path } = asked;
  return relation === 'usages' ? link.computer('editor-find-usages', path, symbol) : link.computer('editor-find-relatives', path, symbol, relation);
}

/** The code graph's places; `looked` says a server was asked and found none, so the graph is not to blame. */
async function graphRelated(asked: Asked, relation: 'usages' | 'implementations' | 'supers', symbol: { word: string; line: number }, looked: boolean): Promise<Found> {
  const answer = await askGraph(asked, relation, symbol);
  const why = !looked && answer?.error === 'not-indexed' ? NOT_INDEXED : RELATIONS[relation].none;
  return { places: (answer?.locations ?? []).map(graphPlace), more: answer?.more === true, why };
}

/** The places tied to the symbol at the cursor, or why there are none. */
export async function relatedPlaces(asked: Asked, relation: Relation): Promise<Found> {
  const { server, capability, none } = RELATIONS[relation];
  const symbol = symbolAt(asked);
  if (!symbol) return { places: [], more: false, why: NO_NAME };
  const extra = relation === 'usages' ? { context: { includeDeclaration: false } } : {};
  const said = server && capability ? await fromServer(asked, capability, `textDocument/${server}`, extra) : null;
  if (said?.length) return { places: said, more: false, why: '' };
  if (relation === 'type') return { places: [], more: false, why: none };
  return graphRelated(asked, relation, symbol, said !== null);
}

/** Whether the place is the name at the cursor itself. */
export function isAtCursor({ path, text, cursor }: Asked, place: Place): boolean {
  if (place.file !== path || place.line !== positionAt(text, cursor).line) return false;
  const word = wordAt(text, cursor);
  if (!word) return false;
  const start = positionAt(text, word.from).character;
  return place.character >= start && place.character <= start + word.to - word.from;
}

/** Files whose lines are read to be shown in the list. */
const MAX_READ = 40;

async function linesOf({ link, path, text }: Asked, file: string): Promise<string[]> {
  if (file === path) return text.split('\n');
  // A file that cannot be read leaves its places without their lines.
  const read = await link.computer('read-file-for-panel', file).catch(() => null);
  const content = read?.content;
  return typeof content === 'string' ? content.split(/\r\n|\r|\n/) : [];
}

/** The places with the text of their lines, where they have none. */
export async function withText(asked: Asked, places: readonly Place[]): Promise<Place[]> {
  const files = [...new Set(places.filter((place) => !place.text).map((place) => place.file))].slice(0, MAX_READ);
  const texts = new Map(await Promise.all(files.map(async (file) => [file, await linesOf(asked, file)] as const)));
  return places.map((place) => ({ ...place, text: place.text || texts.get(place.file)?.[place.line]?.trim().slice(0, 200) }));
}
