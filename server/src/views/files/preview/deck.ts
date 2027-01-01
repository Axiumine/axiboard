// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A PowerPoint presentation as its slides in order, each with its text, its pictures and the notes of the speaker.
import { tokensOf } from './markup';
import { readSlide } from './slide';
import { openZip, type Zip } from './zip';

export interface Slide {
  readonly title: string;
  readonly markdown: string;
  readonly notes: string;
  /** The bytes of its pictures, as base64. */
  readonly pictures: readonly string[];
}

interface Relationship {
  readonly id: string;
  readonly type: string;
  readonly target: string;
}

const PRESENTATION = 'ppt/presentation.xml';

const textOf = (zip: Zip, name: string): string => zip(name)?.toString('utf8') ?? '';

/** A target as the archive names it: relative to the folder of the part that points at it. */
function resolved(from: string, target: string): string {
  if (target.startsWith('/')) return target.slice(1);
  const parts = from.split('/').slice(0, -1);
  for (const part of target.split('/')) {
    if (part === '..') parts.pop();
    else if (part !== '.') parts.push(part);
  }
  return parts.join('/');
}

function relationshipsOf(zip: Zip, part: string): Relationship[] {
  const cut = part.lastIndexOf('/') + 1;
  const xml = textOf(zip, `${part.slice(0, cut)}_rels/${part.slice(cut)}.rels`);
  return tokensOf(xml).flatMap((token) => {
    if (token.kind !== 'open' || token.name !== 'Relationship') return [];
    const of = (name: string): string => token.attributes.get(name) ?? '';
    return [{ id: of('Id'), type: of('Type'), target: resolved(part, of('Target')) }];
  });
}

function slideOf(zip: Zip, part: string): Slide {
  const content = readSlide(textOf(zip, part));
  const related = relationshipsOf(zip, part);
  const notes = related.find(({ type }) => type.endsWith('/notesSlide'));
  const pictures = content.pictures.flatMap((id) => {
    const target = related.find((one) => one.id === id)?.target;
    const bytes = target === undefined ? undefined : zip(target);
    return bytes ? [bytes.toString('base64')] : [];
  });
  // The page of notes has the slide's picture and number beside them: only its body is the speaker's.
  const said = notes ? readSlide(textOf(zip, notes.target)).markdown : '';
  return { title: content.title, markdown: content.markdown, notes: said, pictures };
}

export function readDeck(bytes: Buffer): Slide[] {
  const zip = openZip(bytes);
  const related = new Map(relationshipsOf(zip, PRESENTATION).map(({ id, target }) => [id, target]));
  const order = tokensOf(textOf(zip, PRESENTATION)).flatMap((token) => (token.kind === 'open' && token.name === 'p:sldId' ? [String(token.attributes.get('r:id'))] : []));
  const parts = order.flatMap((id) => related.get(id) ?? []);
  if (!parts.length) throw new Error('This presentation has no slides.');
  return parts.map((part) => slideOf(zip, part));
}
