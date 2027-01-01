// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Go to Definition, Find Usages and the others: one place opens at once, several are listed to pick from, filtered as you
// type. An answer that comes after the cursor moved on does nothing.
import { shortFile } from '@axiboard/shared/lsp-places';
import type { Dialogs } from '../../ui/contract';
import { plainText } from '../../ui/plain-text';
import { definitionPlaces, isAtCursor, relatedPlaces, RELATIONS, withText, type Asked, type Place, type Relation } from './code-places';

export interface Going {
  readonly asked: Asked;
  readonly dialogs: Dialogs;
  /** Whether the editor is still where it was when asked. */
  readonly still: () => boolean;
  readonly open: (place: Place) => void;
}

const MAX_ROWS = 500;

function rowOf(asked: Asked, place: Place, at: number): { id: string; title: string; detail: string } {
  const where = `${shortFile(asked.path, place.file)}:${place.line + 1}`;
  const detail = place.name && place.text ? `${place.name}  ${where}` : where;
  return { id: String(at), title: plainText(place.text || place.name || where), detail: plainText(detail) };
}

/** One place opens at once; several are listed. */
async function show({ asked, dialogs, still, open }: Going, places: readonly Place[], title: string): Promise<void> {
  const [first] = places;
  if (places.length === 1 && first) {
    open(first);
    return;
  }
  const listed = await withText(asked, places.slice(0, MAX_ROWS));
  if (!still()) return;
  const picked = await dialogs.pick({ title, choices: listed.map((place, at) => rowOf(asked, place, at)) });
  const place = picked === null ? undefined : listed[Number(picked)];
  if (place) open(place);
}

export async function goToRelated(going: Going, relation: Relation): Promise<void> {
  const { places, more, why } = await relatedPlaces(going.asked, relation);
  if (!going.still()) return;
  if (!places.length) {
    going.dialogs.notice(why);
    return;
  }
  await show(going, places, `${RELATIONS[relation].title}: ${places.length}${more ? '+' : ''}`);
}

export async function goToDefinition(going: Going): Promise<void> {
  const { places, why } = await definitionPlaces(going.asked);
  if (!going.still()) return;
  if (!places.length) going.dialogs.notice(why);
  else if (places.every((place) => isAtCursor(going.asked, place))) await goToRelated(going, 'usages');
  else await show(going, places, `Definitions: ${places.length}`);
}
