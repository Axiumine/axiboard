// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What a session may draw on the user's screen, to point at something: a few
// marks, with a few words. The shapes and their limits are Freefall's (draw.py,
// MIT), written again here; its licence is in scripts/third-party-extra.js.
//
// A drawing must never pass for a window, of the system or of anyone. So a mark
// has no colour, size of its letters or icon to choose; its words are few, on
// one line, of plain letters; and none asks for a password or a code, as far as
// a list of phrases can tell: it helps, and promises nothing. Which
// marks are Axiboard's is said by how they are drawn (views/screen/).

import { plain } from '../voice/words';
import { refuse } from '../session-control-messages';
import type { Area, Point, ShotMap, Size } from './coordinates';

export const MARK_KINDS = ['circle', 'arrow', 'box', 'label', 'pointer', 'step'] as const;
type MarkKind = (typeof MARK_KINDS)[number];

export const MAX_MARKS = 8;
/** How many of them may have words. */
export const MAX_TEXTS = 4;
export const MAX_TEXT = 60;
/** All of them together: words are the one part of a drawing that hides what is under it. */
export const MAX_WORDS = 120;
export const MAX_STEP = 99;

/** A mark as a session asks for it, in pixels of the image it looked at. */
export interface MarkArgs extends Point {
  kind: MarkKind;
  radius?: number;
  width?: number;
  height?: number;
  toX?: number;
  toY?: number;
  number?: number;
  text?: string;
}

/** A mark as it is drawn, in points of the screen. */
export type Mark = { text: string | null } & ({ kind: 'circle'; at: Point; radius: Size } | { kind: 'box'; area: Area } | { kind: 'arrow'; from: Point; to: Point } | { kind: 'label' | 'pointer'; at: Point } | { kind: 'step'; at: Point; number: number });

// Pictures (a padlock, a warning sign), characters that are drawn as nothing or turn the line around, those a font has of its own (a maker's logo), and letters buried in marks.
const NOT_PLAIN = /[^\p{L}\p{M}\p{N}\p{P}\p{S} ]|[\p{Extended_Pictographic}\p{Default_Ignorable_Code_Point}\u2800]/u;
const BURIED = /\p{M}{3}/u;
// A word of Latin letters with one of another alphabet that looks the same.
const LOOKALIKE = /\p{Script=Latin}[\p{Script=Cyrillic}\p{Script=Greek}]|[\p{Script=Cyrillic}\p{Script=Greek}]\p{Script=Latin}/u;
const withoutAccents = (line: string): string => line.normalize('NFD').replace(/\p{M}/gu, '');

const ASKING = '(?:enter|re enter|reenter|type|give|send|share|tell|provide|paste|input|write|confirm|submit|say|what s|what is|inserisci|inserire|immetti|scrivi|digita|incolla|conferma|invia|fornisci|dimmi|qual e)';
const CODES = '(?:verification|security|one time|2fa|login|sms|authentication) codes?|codice (?:di (?:verifica|sicurezza|accesso|conferma|autenticazione)|otp|sms|2fa|monouso)';
const ASKS_SECRET = new RegExp(`\\b${ASKING}\\b.{0,30}?\\b(?:passwords?|passcodes?|passphrases?|pin|otp|parola d ordine|${CODES})\\b`);

/** Whether they ask for a secret, each alone or any two together, in either order: a phrase may be drawn in pieces. */
function asksSecret(texts: readonly string[]): boolean {
  const lines = texts.map(plain);
  const pairs = lines.flatMap((one, at) => lines.filter((_, other) => other !== at).flatMap((other) => [`${one} ${other}`, `${one}${other}`]));
  return [...lines, ...pairs].some((line) => ASKS_SECRET.test(line));
}

function wordsOf({ kind, text = '' }: MarkArgs): string | null {
  const line = text.replace(/\s+/g, ' ').trim();
  if (!line) return null;
  if (NOT_PLAIN.test(line) || BURIED.test(line)) refuse(`The text of a ${kind} may have letters, digits and punctuation only: no emoji, icons or hidden characters.`);
  if (LOOKALIKE.test(withoutAccents(line))) refuse(`The text of a ${kind} has a word with letters of more than one alphabet.`);
  return line;
}

/** Reads the marks of one image. */
class MarkReader {
  private readonly map: ShotMap;

  constructor(map: ShotMap) {
    this.map = map;
  }

  read(given: MarkArgs): Mark {
    const text = wordsOf(given);
    switch (given.kind) {
      case 'circle':
        return { kind: 'circle', at: this.at(given), radius: this.radius(given), text };
      case 'box':
        return { kind: 'box', area: this.box(given), text };
      case 'arrow':
        return { kind: 'arrow', from: this.at(given), to: this.end(given), text };
      case 'step':
        return { kind: 'step', at: this.at(given), number: given.number ?? refuse('A step needs "number".'), text };
      case 'label':
        return { kind: 'label', at: this.at(given), text: text ?? refuse('A label needs "text".') };
      case 'pointer':
        return { kind: 'pointer', at: this.at(given), text };
    }
  }

  private at(point: Point): Point {
    const { image } = this.map;
    if (!this.map.holds(point)) refuse(`The point ${point.x}, ${point.y} is outside the image, which is ${image.width} by ${image.height} pixels.`);
    return this.map.toScreen(point);
  }

  private radius({ radius }: MarkArgs): Size {
    const { image } = this.map;
    const size = radius ?? refuse('A circle needs "radius".');
    if (size * 2 > Math.max(image.width, image.height)) refuse('The circle is larger than the image.');
    return this.map.toScreenSize({ width: size, height: size });
  }

  private box({ x, y, width, height }: MarkArgs): Area {
    this.at({ x, y });
    if (width === undefined || height === undefined) return refuse('A box needs "width" and "height".');
    const { image } = this.map;
    if (x + width > image.width || y + height > image.height) refuse('The box ends outside the image.');
    return this.map.toScreenArea({ x, y, width, height });
  }

  private end({ x, y, toX, toY }: MarkArgs): Point {
    if (toX === undefined || toY === undefined) return refuse('An arrow needs "toX" and "toY".');
    if (toX === x && toY === y) refuse('An arrow needs two different points.');
    return this.at({ x: toX, y: toY });
  }
}

/** The marks a session asks for on an image, on the screen; refused all together when one is wrong. */
export function readMarks(given: readonly MarkArgs[], map: ShotMap): Mark[] {
  const reader = new MarkReader(map);
  const marks = given.map((mark) => reader.read(mark));
  const texts = marks.flatMap(({ text }) => text ?? []);
  if (texts.length > MAX_TEXTS) refuse(`At most ${MAX_TEXTS} of the marks may have "text".`);
  if (texts.join('').length > MAX_WORDS) refuse(`The texts of the marks have more than ${MAX_WORDS} letters together.`);
  if (asksSecret(texts)) refuse('The texts of the marks ask for a password or a code. Nothing drawn on the screen may do that.');
  return marks;
}
