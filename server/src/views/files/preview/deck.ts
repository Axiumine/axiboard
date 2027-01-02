// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A PowerPoint presentation as its slides in order, each with its text, its pictures and the notes of the speaker. A part
// is read once, however often it is referred to, and what is over the limits is said not to be shown.
import { tokensOf } from './markup';
import { MOST_PICTURE_BYTES } from '../../../ui/picture';
import { readSlide } from './slide';
import { openZip, type Zip } from './zip';

export interface Slide {
  readonly title: string;
  readonly markdown: string;
  readonly notes: string;
  /** The bytes of its pictures, as base64. */
  readonly pictures: readonly string[];
  /** What of it is not shown, in words. */
  readonly leftOut: readonly string[];
}

export interface Deck {
  readonly slides: readonly Slide[];
  /** Says that the presentation has more slides than these; null when it has not. */
  readonly more: string | null;
}

interface Relationship {
  readonly id: string;
  readonly type: string;
  readonly target: string;
}

const PRESENTATION = 'ppt/presentation.xml';
const MOST_SLIDES = 500;
/** The pictures of one slide: each is decoded when the slide is drawn. */
const MOST_PICTURES = 12;
/** What one part of XML may unpack to: reading it takes many times as much. */
const MOST_XML = 4 * 1024 * 1024;

const SLIDE_LEFT = 'This slide is not shown: it unpacks to too much.';
const NOTES_LEFT = 'Its notes are not shown: they unpack to too much.';
const RELATED_LEFT = 'Its pictures and notes are not shown: they unpack to too much.';
const picturesLeft = (count: number): string => `Pictures of this slide that are not shown: ${count}.`;

/** What is read of a presentation, each part once. */
interface Parts {
  readonly zip: Zip;
  readonly slides: Map<string, Slide>;
  readonly pictures: Map<string, string>;
  readonly notes: Map<string, string | null>;
}

/** The text of a part of XML; '' for none, null for one that is left out. */
function textOf(zip: Zip, name: string): string | null {
  const bytes = zip(name, MOST_XML);
  return bytes === null ? null : (bytes?.toString('utf8') ?? '');
}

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

/** null where they are left out. */
function relationshipsOf(zip: Zip, part: string): Relationship[] | null {
  const cut = part.lastIndexOf('/') + 1;
  const xml = textOf(zip, `${part.slice(0, cut)}_rels/${part.slice(cut)}.rels`);
  if (xml === null) return null;
  return tokensOf(xml).flatMap((token) => {
    if (token.kind !== 'open' || token.name !== 'Relationship') return [];
    const of = (name: string): string => token.attributes.get(name) ?? '';
    return [{ id: of('Id'), type: of('Type'), target: resolved(part, of('Target')) }];
  });
}

/** A picture as base64; undefined for one the archive lacks, null for one too large to be drawn. */
function pictureOf({ zip, pictures }: Parts, target: string): string | null | undefined {
  const held = pictures.get(target);
  if (held !== undefined) return held;
  const bytes = zip(target, MOST_PICTURE_BYTES);
  if (!bytes) return bytes;
  const made = bytes.toString('base64');
  pictures.set(target, made);
  return made;
}

/** The first pictures of a slide, and how many of it are left out. */
function picturesOf(parts: Parts, ids: readonly string[], related: readonly Relationship[]): { pictures: string[]; left: number } {
  const targets = new Map(related.map(({ id, target }) => [id, target]));
  const pictures: string[] = [];
  let left = 0;
  for (const id of ids) {
    const target = targets.get(id);
    if (target === undefined) continue;
    const made = pictures.length < MOST_PICTURES ? pictureOf(parts, target) : null;
    if (made === null) left += 1;
    else if (made !== undefined) pictures.push(made);
  }
  return { pictures, left };
}

/** What the speaker says; null where it is left out. */
function notesOf({ zip, notes }: Parts, target: string): string | null {
  let said = notes.get(target);
  if (said === undefined) {
    const xml = textOf(zip, target);
    // The page of notes has the slide's picture and number beside them: only its body is the speaker's.
    said = xml === null ? null : readSlide(xml).markdown;
    notes.set(target, said);
  }
  return said;
}

const empty = (leftOut: string): Slide => ({ title: '', markdown: '', notes: '', pictures: [], leftOut: [leftOut] });

function slideOf(parts: Parts, part: string): Slide {
  const xml = textOf(parts.zip, part);
  if (xml === null) return empty(SLIDE_LEFT);
  const content = readSlide(xml);
  const { title, markdown } = content;
  const related = relationshipsOf(parts.zip, part);
  if (!related) return { title, markdown, notes: '', pictures: [], leftOut: [RELATED_LEFT] };
  const { pictures, left } = picturesOf(parts, content.pictures, related);
  const page = related.find(({ type }) => type.endsWith('/notesSlide'));
  const notes = page ? notesOf(parts, page.target) : '';
  const leftOut = [...(left ? [picturesLeft(left)] : []), ...(notes === null ? [NOTES_LEFT] : [])];
  return { title, markdown, notes: notes ?? '', pictures, leftOut };
}

/** The parts of the slides, in their order. */
function orderOf(zip: Zip): string[] {
  const related = relationshipsOf(zip, PRESENTATION);
  const xml = textOf(zip, PRESENTATION);
  if (!related || xml === null) throw new Error('This presentation unpacks to too much to be shown.');
  const targets = new Map(related.map(({ id, target }) => [id, target]));
  const order = tokensOf(xml).flatMap((token) => (token.kind === 'open' && token.name === 'p:sldId' ? [String(token.attributes.get('r:id'))] : []));
  return order.flatMap((id) => targets.get(id) ?? []);
}

export function readDeck(bytes: Buffer): Deck {
  const held: Parts = { zip: openZip(bytes), slides: new Map(), pictures: new Map(), notes: new Map() };
  const order = orderOf(held.zip);
  if (!order.length) throw new Error('This presentation has no slides.');
  const slides = order.slice(0, MOST_SLIDES).map((part) => {
    const slide = held.slides.get(part) ?? slideOf(held, part);
    held.slides.set(part, slide);
    return slide;
  });
  const more = order.length > slides.length ? `Only the first ${slides.length} of ${order.length} slides are shown.` : null;
  return { slides, more };
}
