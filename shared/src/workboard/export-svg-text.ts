// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// export-svg-text.ts — the words of an element in an exported SVG: wrapped by the mean width of a letter, as there is no
// measuring here, each stretch with its look.
//
// Shared with the phone app (@axiboard/shared): no DOM, no Node.
import { LINE } from './fit';
import type { Align, Box, Marks, Paragraph, Rich, Run } from './types';

interface TextLook {
  size: number;
  color: string;
  align: Align;
  font?: string;
  /** In the middle of the height, or at its foot, and not at its top. */
  valign?: 'top' | 'middle' | 'bottom';
  /** The colour of a mark's own colour. */
  colorOf: (color: string) => string;
}

const LETTER = 0.56;
const FONT = "-apple-system, 'Segoe UI', Roboto, sans-serif";

/** Characters that XML does not take are left out. */
/** Whether XML takes a character: no control but tabs and line breaks, and no half of a pair. */
function isXmlChar(sign: string): boolean {
  const code = sign.codePointAt(0) ?? 0;
  if (code < 0x20) return sign === '\t' || sign === '\n' || sign === '\r';
  return code < 0xd800 || (code > 0xdfff && code !== 0xfffe && code !== 0xffff);
}
const ENTITIES: Readonly<Record<string, string>> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' };
const escapeXml = (text: string): string =>
  Array.from(text)
    .filter(isXmlChar)
    .map((sign) => ENTITIES[sign] ?? sign)
    .join('');

interface Piece {
  text: string;
  marks: Marks;
}
interface Line {
  pieces: Piece[];
  indent: number;
  align: Align | undefined;
}

const SIGNS: Readonly<Record<Paragraph['kind'], (done: boolean, at: number) => string>> = { p: () => '', ul: () => '• ', ol: (_done, at) => `${at}. `, task: (done) => (done ? '☑ ' : '☐ ') };

/** The words of a run, each with the blank after it. */
function wordsOf([text, marks = {}]: Run): Piece[] {
  const pieces: Piece[] = [];
  for (const part of text.split(' ')) pieces.push({ text: `${part} `, marks });
  const last = pieces.at(-1);
  if (last) last.text = last.text.slice(0, -1);
  return pieces.filter((piece) => piece.text !== '');
}

function wrapped(paragraph: Paragraph, sign: string, width: number, size: number): Line[] {
  const indent = (paragraph.level ?? 0) * size;
  const most = Math.max(1, Math.floor((width - indent) / (size * LETTER)));
  const lines: Piece[][] = [sign ? [{ text: sign, marks: {} }] : []];
  let used = sign.length;
  for (const word of paragraph.r.flatMap(wordsOf)) {
    let { text } = word;
    if (used > 0 && used + text.trimEnd().length > most) {
      lines.push([]);
      used = 0;
    }
    // A word longer than the line is cut.
    while (text.length > most) {
      lines.at(-1)?.push({ text: text.slice(0, most), marks: word.marks });
      lines.push([]);
      text = text.slice(most);
    }
    lines.at(-1)?.push({ text, marks: word.marks });
    used += text.length;
  }
  return lines.map((pieces) => ({ pieces, indent, align: paragraph.align }));
}

function linesOf(rich: Rich, width: number, size: number): Line[] {
  let number = 0;
  return rich.p.flatMap((paragraph) => {
    number = paragraph.kind === 'ol' ? number + 1 : 0;
    return wrapped(paragraph, SIGNS[paragraph.kind](paragraph.done === true, number), width, size);
  });
}

function spanOf({ text, marks }: Piece, { colorOf }: TextLook): string {
  const decoration = [marks.u && 'underline', (marks.s ?? false) && 'line-through'].filter(Boolean).join(' ');
  const attributes = [marks.b && 'font-weight="700"', marks.i && 'font-style="italic"', marks.code && 'font-family="monospace"', decoration && `text-decoration="${decoration}"`, marks.color && `fill="${escapeXml(colorOf(marks.color))}"`, marks.size && `font-size="${marks.size}"`].filter(Boolean);
  return `<tspan ${attributes.join(' ')}>${escapeXml(text)}</tspan>`;
}

const ANCHORS: Readonly<Record<Align, readonly [anchor: string, part: number]>> = { left: ['start', 0], center: ['middle', 0.5], right: ['end', 1], justify: ['start', 0] };
const SHARE = { top: 0, middle: 0.5, bottom: 1 } as const;

function textSvg(rich: Rich, [x, y, width, height]: Box, look: TextLook): string {
  const lines = linesOf(rich, width, look.size);
  const step = look.size * LINE;
  const top = y + Math.max(0, height - lines.length * step) * SHARE[look.valign ?? 'top'];
  const out = lines.map(({ pieces, indent, align }, index) => {
    const [anchor, part] = ANCHORS[align ?? look.align];
    const at = x + indent + (width - indent) * part;
    return `<text x="${at}" y="${Math.round((top + step * index + look.size) * 10) / 10}" text-anchor="${anchor}" xml:space="preserve">${pieces.map((piece) => spanOf(piece, look)).join('')}</text>`;
  });
  return `<g font-family="${escapeXml(look.font ?? FONT)}" font-size="${look.size}" fill="${escapeXml(look.color)}">${out.join('')}</g>`;
}

export type { TextLook };
export { escapeXml, textSvg };
