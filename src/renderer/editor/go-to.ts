// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Going from a symbol to the others it is tied to: its usages, what implements
// it, its type, what it implements. The language server answers when it can,
// else the code graph (codebase-memory-mcp). One place opens at once, several
// are listed (place-list.ts).
import type { EditorView } from '@codemirror/view';
import type { PlacesAnswer } from '../../common/ipc/types';
import { maybe } from '../../common/maybe';
import { optionalApi } from '../state/optional-api';
import { editorContext } from './prefs';
import { flash, openPlace } from './places';
import type { Place } from './places';
import { showPlaceList } from './place-list';
import type { LspConnection, LspRelation } from './addons/lsp';

type Relation = 'usages' | 'implementations' | 'type' | 'supers';
type Connection = Pick<LspConnection, 'placesAt' | 'setOpener'> | null | undefined;

/** How each is asked of a server (which has no request for what a symbol implements), and what the editor says. */
const RELATIONS: Record<Relation, { server?: LspRelation; title: string; none: string }> = {
  usages: { server: 'references', title: 'Usages', none: 'No usages found' },
  implementations: { server: 'implementation', title: 'Implementations', none: 'No implementation found' },
  type: { server: 'typeDefinition', title: 'Type declarations', none: 'No type declaration found (it needs a language server)' },
  supers: { title: 'Implemented or extended', none: 'It implements or extends nothing' },
};

const NOT_INDEXED = 'Not in the code graph: index the project in Node Knowledge';

/** Files whose lines are read to be shown in the list. */
const MAX_READ = 40;

/** The answer of the code graph, or null for a relation it does not have. */
function askGraph(file: string, relation: Relation, at: { word: string; line: number }): Promise<PlacesAnswer | null> {
  const api = optionalApi();
  const answer = relation === 'usages' ? api?.editorFindUsages?.(file, at) : api?.editorFindRelatives?.(file, at, relation);
  return relation === 'type' || !answer ? Promise.resolve(null) : answer;
}

async function linesOf(view: EditorView, file: string): Promise<string[]> {
  if (file === view.state.facet(editorContext).file) return view.state.doc.toJSON();
  const read = await optionalApi()
    ?.readFileForPanel?.(file)
    .catch(() => null);
  return typeof read?.content === 'string' ? read.content.split(/\r\n|\r|\n/) : [];
}

/** A server's places, with the text of their lines. */
async function withText(view: EditorView, places: Place[]): Promise<Place[]> {
  const files = [...new Set(places.map((p) => p.file))].slice(0, MAX_READ);
  const texts = new Map(await Promise.all(files.map(async (file) => [file, await linesOf(view, file)] as const)));
  return places.map((p) => ({ ...p, text: texts.get(p.file)?.[p.line]?.trim().slice(0, 200) }));
}

/** The code graph's places, which count from 1. */
function placesOf(answer: PlacesAnswer | null): { places: Place[]; more: boolean } {
  const found = answer?.locations ?? [];
  return { places: found.map((l) => ({ ...l, line: Math.max(0, l.line - 1), character: Math.max(0, l.column - 1) })), more: !!answer?.more };
}

/** The places tied to the symbol at the cursor, or why there are none. */
async function relatedPlaces(view: EditorView, relation: Relation, connection: Connection): Promise<{ places: Place[]; more: boolean; why: string }> {
  const { server, none } = RELATIONS[relation];
  const { file } = view.state.facet(editorContext);
  const word = view.state.wordAt(view.state.selection.main.head);
  if (!file || !word) return { places: [], more: false, why: 'No name under the cursor' };
  const at = { word: view.state.sliceDoc(word.from, word.to), line: view.state.doc.lineAt(word.from).number };
  const fromServer = server && connection ? await connection.placesAt(view, server) : null;
  if (fromServer?.length) return { places: await withText(view, fromServer), more: false, why: '' };
  const answer = await askGraph(file, relation, at);
  // A server that looked and found nothing is believed; else the graph says why it could not look.
  return { ...placesOf(answer), why: !fromServer && answer?.error === 'not-indexed' ? NOT_INDEXED : none };
}

/** Go to what is tied to the symbol at the cursor: at once when it is one place, else from a list. */
async function goToRelated(view: EditorView, relation: Relation, connection: Connection): Promise<void> {
  const { places, more, why } = await relatedPlaces(view, relation, connection);
  const first = maybe(places[0]);
  if (!first) {
    flash(view, why);
    return;
  }
  const hooks = view.state.facet(editorContext).hooks;
  const openLocation = hooks?.openLocation?.bind(hooks);
  if (connection && openLocation) connection.setOpener((file) => openLocation(file, {}));
  if (places.length === 1) {
    await openPlace(view, first);
    return;
  }
  showPlaceList(view, places, `${RELATIONS[relation].title}: ${places.length}${more ? '+' : ''}`);
}

export { goToRelated };
export type { Relation, Connection };
