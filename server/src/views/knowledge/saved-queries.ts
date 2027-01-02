// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Cypher queries of the Query view: the examples, those the project keeps, and the labels and links of the graph to
// write into one.
import { queriesWith } from '@axiboard/shared/knowledge-ask';
import { CYPHER_EXAMPLES } from '@axiboard/shared/knowledge-model';
import type { KnowledgeStatus } from '@axiboard/shared/remote/dto-review';
import type { Dialogs } from '../../ui/contract';
import type { Link } from '../../link/link';
import { plainText } from '../../ui/plain-text';
import { saveSettings } from './actions';
import { readSchema, readStatus } from './data';
import type { FolderTarget } from './data';

export type Saved = KnowledgeStatus['settings']['savedQueries'];
type SavedQuery = Saved[number];

export interface Editing {
  readonly text: string;
  readonly graph: 'code' | 'missed';
  /** The saved query the text was taken from. */
  readonly picked: number | null;
}

/** An example or a saved query to write in the box. */
export async function askQuery(dialogs: Dialogs, saved: Saved): Promise<Partial<Editing>> {
  const examples = CYPHER_EXAMPLES.map((q, i) => ({ id: `example:${i}`, title: q.name, query: q.query, picked: null }));
  const kept = saved.map((q, i) => ({ id: `saved:${i}`, title: plainText(q.name || q.query), detail: 'Saved', query: q.query, picked: i }));
  const choices = [...examples, ...kept];
  const id = await dialogs.pick({ title: 'Queries', choices });
  const found = choices.find((one) => one.id === id);
  return found ? { text: found.query, picked: found.picked } : {};
}

/** A label or a link of the graph, written at the end of the query. */
export async function askInsert(dialogs: Dialogs, link: Link, at: FolderTarget, text: string): Promise<Partial<Editing>> {
  const schema = await readSchema(link, at);
  const words = [...schema.labels.map((x) => `:${x.label}`), ...schema.edges.map((x) => `[:${x.type}]`)];
  const picked = await dialogs.pick({ title: 'Insert', choices: words.map((word) => ({ id: word, title: plainText(word) })) });
  return picked === null ? {} : { text: `${text} ${picked}` };
}

/** The saved queries as they are now: another window may have changed them while a question was open. */
const savedNow = async (link: Link, projectId: string): Promise<Saved> => (await readStatus(link, projectId)).settings.savedQueries;

/** Keeps the query under the name written; whether it was kept. */
export async function saveQuery(dialogs: Dialogs, link: Link, projectId: string, text: string): Promise<boolean> {
  const name = await dialogs.prompt({ title: 'Save query', verb: 'save', label: 'Name of the query (empty: the start of its text)' });
  if (name === null) return false;
  await saveSettings(link, projectId, { savedQueries: queriesWith(await savedNow(link, projectId), name, text) });
  return true;
}

/** Forgets a saved query, after a yes; whether it was forgotten. */
export async function forgetQuery(dialogs: Dialogs, link: Link, projectId: string, query: SavedQuery): Promise<boolean> {
  const title = `Forget the saved query “${plainText(query.name || query.query)}”?`;
  if (!(await dialogs.confirm({ title, text: 'It is taken off the saved queries of this project.', yes: 'Forget', danger: true }))) return false;
  const saved = await savedNow(link, projectId);
  await saveSettings(link, projectId, { savedQueries: saved.filter((q) => q.name !== query.name || q.query !== query.query) });
  return true;
}
