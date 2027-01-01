// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the Sessions list shows, as the desktop's "Filter & view" and its search, kept over a restart: one set for the
// list of every session, one for a project's.
import { isList, isRecord } from '@axiboard/shared/is-record';
import { OVERVIEW_LIMITS } from '@axiboard/shared/session-overview';
import { choice, defaults, normalizePlace, normalizeView, type Place, type SessionView } from '@axiboard/shared/session-view-model';
import { preference, type Preference } from '../../ui/preferences';
import { clamped, SEARCH_WHERE, type SearchWhere } from '../session-overview/prefs';

export interface ListChoices {
  /** The shared model's choices; its one agent and one place are not used: this list takes several of each. */
  readonly view: SessionView;
  /** Grouped by track, which the shared model does not know. */
  readonly byTrack: boolean;
  /** The agents and the places listed; none of them for all. */
  readonly agents: readonly string[];
  readonly places: readonly Place[];
  /** Where the search looks, and how many of the first, or last, messages. */
  readonly where: SearchWhere;
  readonly messages: number;
  /** The keys of the folded groups. */
  readonly collapsed: readonly string[];
}

/** Closed sessions show, unlike the desktop's side bar, since this list is the only one there is. */
export const DEFAULT_CHOICES: ListChoices = { view: { ...defaults(), includeClosed: true }, byTrack: false, agents: [], places: [], where: 'all', messages: 1, collapsed: [] };

const texts = (value: unknown): string[] => (isList(value) ? value.filter((one): one is string => typeof one === 'string') : []);

const places = (value: unknown): Place[] => (isList(value) ? value.flatMap((one) => normalizePlace(one) ?? []) : []);

/** Saved choices of any age or shape as ones the list can use. */
export function listChoices(stored: unknown): ListChoices | undefined {
  if (!isRecord(stored)) return undefined;
  return {
    view: normalizeView(stored['view']),
    byTrack: stored['byTrack'] === true,
    agents: texts(stored['agents']),
    places: places(stored['places']),
    where: choice(SEARCH_WHERE, stored['where'], DEFAULT_CHOICES.where),
    messages: clamped(stored['messages'], OVERVIEW_LIMITS.n, DEFAULT_CHOICES.messages),
    collapsed: texts(stored['collapsed']),
  };
}

const ALL = preference<ListChoices>('list.all', DEFAULT_CHOICES, listChoices);
const PROJECT = preference<ListChoices>('list.project', DEFAULT_CHOICES, listChoices);

export const listPreference = (inProject: boolean): Preference<ListChoices> => (inProject ? PROJECT : ALL);
