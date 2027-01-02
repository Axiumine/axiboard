// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The filters of the runs: each sets one of GitHub's qualifiers in the search, as the desktop's menus do.
import { EVENTS, parseQuery, setQualifier, STATUS_FILTERS } from '@axiboard/shared/actions-model';
import { attempt } from '../../ui/attempt';
import type { Choice } from '../../ui/contract';
import { plainText } from '../../ui/plain-text';
import { menu } from '../forges/dialogs';
import { withRemote } from '../forges/repo';
import { answered } from '../forges/text';
import type { ActionsContext } from './actions-data';

interface Filtering {
  readonly query: string;
  /** Who started the runs read so far. */
  readonly actors: readonly string[];
  readonly change: (query: string) => void;
}

interface Qualifier {
  readonly key: 'event' | 'is' | 'branch' | 'actor';
  readonly title: string;
  readonly options: readonly Choice[];
  /** A value that is not among the options may be written. */
  readonly typed?: boolean;
}

/** A choice for each value, as it is sent, drawn as plain text. */
const plainly = (values: readonly string[]): Choice[] => values.map((value) => ({ id: value, title: plainText(value) }));

const written = (text: string): Choice | null => (text.trim() ? { id: text.trim(), title: text.trim() } : null);

async function setOne({ dialogs }: ActionsContext, { query, change }: Filtering, { key, title, options, typed = false }: Qualifier): Promise<void> {
  const current = parseQuery(query)[key] ?? '';
  const choices = current ? [{ id: '', title: 'Clear this filter' }, ...options] : options;
  const chosen = await dialogs.pick({ title, choices, initial: current, ...(typed ? { typed: written } : {}) });
  if (chosen !== null) change(setQualifier(query, key, chosen));
}

/** The computer gives the first 50 branches that hold what is typed. */
async function setBranch(context: ActionsContext, filtering: Filtering): Promise<void> {
  const { dialogs, link, ref } = context;
  const query = await dialogs.prompt({ title: 'Filter by branch', label: 'Find a branch (empty lists the first)', verb: 'find' });
  if (query === null) return;
  const asked = query.trim() ? { query: query.trim() } : {};
  const refs = answered(await link.request('get-actions-refs', ref.projectId, ref.folder, withRemote(ref, asked)), 'The branches could not be read.');
  await setOne(context, filtering, { key: 'branch', title: 'Filter by branch', options: plainly(refs.branches), typed: true });
}

async function search({ dialogs }: ActionsContext, { query, change }: Filtering): Promise<void> {
  const text = await dialogs.prompt({ title: 'Search runs', label: 'Words of a run, such as its title or branch', verb: 'find', initial: query });
  if (text !== null) change(text.trim());
}

export function pickFilter(context: ActionsContext, filtering: Filtering): Promise<void> {
  const now = parseQuery(filtering.query);
  const one = (qualifier: Qualifier) => () => setOne(context, filtering, qualifier);
  const states = STATUS_FILTERS.map(({ value, label }) => ({ id: value, title: label }));
  return menu(context.dialogs, 'Filter runs', [
    { title: 'Filter by event', detail: now.event ?? '', run: one({ key: 'event', title: 'Filter by event', options: plainly(EVENTS) }) },
    { title: 'Filter by status', detail: now.is ?? '', run: one({ key: 'is', title: 'Filter by status', options: states }) },
    { title: 'Filter by branch', detail: now.branch ?? '', run: () => attempt(context.dialogs, () => setBranch(context, filtering)) },
    { title: 'Filter by actor', detail: now.actor ?? '', run: one({ key: 'actor', title: 'Filter by actor', options: plainly(filtering.actors), typed: true }) },
    { title: 'Search', detail: 'branch:main actor:ann event:push', run: () => search(context, filtering) },
    !!filtering.query && { title: 'Clear filter', run: () => filtering.change('') },
  ]);
}
