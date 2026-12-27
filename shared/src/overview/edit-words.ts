// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// edit-words.ts — what is said while an Overview is composed: each step, for a screen reader, and the questions.
//
// Shared with the phone app (@axiboard/shared): no DOM, no Node.
import { CATALOG } from './catalog';
import type { EditScope, StartFrom } from './edit';
import { isWidgetId } from './layout';
import type { Placed } from './types';

/** The name of a widget; its id for one of a newer version. */
const titleOf = (id: string): string => (isWidgetId(id) ? CATALOG[id].title : id);

const counted = (count: number, one: string): string => `${count} ${one}${count === 1 ? '' : 's'}`;

const placeText = ({ x, y }: Pick<Placed, 'x' | 'y'>): string => `column ${x + 1}, row ${y + 1}`;
const sizeText = ({ w, h }: Pick<Placed, 'w' | 'h'>): string => `${counted(w, 'column')} wide, ${counted(h, 'row')} high`;

const movedText = (item: Placed): string => `${titleOf(item.id)}, ${placeText(item)}`;
const resizedText = (item: Placed): string => `${titleOf(item.id)}, ${sizeText(item)}`;
const addedText = (item: Placed): string => `${titleOf(item.id)} added, ${placeText(item)}`;
const removedText = (id: string): string => `${titleOf(id)} removed`;
/** A step that had nowhere to go. */
const stayedText = (item: Placed, what: 'place' | 'size'): string => `${titleOf(item.id)} stays ${what === 'place' ? 'in ' + placeText(item) : sizeText(item)}`;

const SCOPES: Readonly<Record<EditScope, string>> = { all: 'All projects', project: 'Only this project' };

/** What each choice does, for a project with an Overview of its own or without. */
function scopeHint(scope: EditScope, isOwn: boolean, project: string): string {
  if (scope === 'project') return isOwn ? `${project} keeps its own Overview.` : `${project} gets its own Overview, and no longer follows the common one.`;
  return isOwn ? `The common Overview becomes this one, and ${project} follows it again.` : 'Every project without an Overview of its own shows it.';
}

/** The question before a project goes back to the common Overview. */
const followText = (project: string): string => `${project} will show the common Overview. Its own is removed, with what you changed in it now. This cannot be undone.`;

/** The compositions to start from, in the order they are offered. */
const START_NAMES: readonly (readonly [StartFrom, string])[] = [
  ['default', 'Suggested'],
  ['before', 'Classic'],
  ['empty', 'Empty'],
];

const START_SAID: Readonly<Record<StartFrom, string>> = {
  default: 'The suggested Overview',
  before: 'The classic Overview',
  empty: 'An empty Overview',
};

const startedText = (from: StartFrom, count: number): string => (count ? `${START_SAID[from]}, ${counted(count, 'widget')}` : START_SAID[from]);

/** It is the one on screen already: nothing changes. */
const ALREADY: Readonly<Record<StartFrom, string>> = {
  default: 'Already the suggested composition',
  before: 'Already the classic composition',
  empty: 'Already empty',
};

/** What is saved, for the question before it is lost: “the changes you made to the Overview of all projects”. */
const editName = (scope: EditScope, project: string): string => (scope === 'all' ? 'the Overview of all projects' : `the Overview of ${project}`);

const CHANGED_ELSEWHERE = 'This overview was changed on another device.';

/** What each of the two answers to it does. */
const CHANGED_HINT = 'The new one takes the place of what you composed, and Undo brings yours back. Yours replaces the new one.';

const UNREADABLE: Readonly<Record<EditScope, string>> = {
  all: 'The Overview saved for all projects could not be read: it may be of a newer version of Axiboard. Done replaces it.',
  project: 'The Overview saved for this project could not be read: it may be of a newer version of Axiboard. Done replaces it.',
};

export { titleOf, placeText, sizeText, movedText, resizedText, addedText, removedText, stayedText, startedText, editName, scopeHint, followText, ALREADY, SCOPES, START_NAMES, CHANGED_ELSEWHERE, CHANGED_HINT, UNREADABLE };
