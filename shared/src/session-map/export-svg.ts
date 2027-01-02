// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The session map as a drawing: what is in sight, with the filters of that moment.
import { ROW_STATE_WORDS } from '../session-state-word';
import type { RowState } from '../session-state-word';
import type { SeenNode } from './filters';
import { CARD_WIDTH, ORIGIN_HEIGHT, ORIGIN_WIDTH } from './layout';
import type { MapLayout, PlacedCard, PlacedLine, PlacedOrigin, PlacedProject } from './layout';
import { VEILED, belongs, counted, figures, originName, questionFacts, thingFacts } from './words';
import type { MapWords } from './words';

/** The colours of the app at that moment. */
interface MapPalette {
  ground: string;
  card: string;
  border: string;
  text: string;
  dim: string;
  started: string;
  asked: string;
  made: string;
  states: Readonly<Record<RowState, string>>;
}

interface MapDrawing {
  words: MapWords;
  palette: MapPalette;
  /** How wide a text is; about right where nothing can measure it. */
  measure?: ((text: string, size: number, weight: number) => number) | undefined;
  /** What goes in the drawing's <style>, such as the font. */
  style?: string | undefined;
}

const FONT = "Inter, system-ui, 'Segoe UI', sans-serif";
const MARGIN = 24;
const INSIDE = CARD_WIDTH - 24;
const FADED = 0.34;
const DASHES = ' stroke-dasharray="5 4"';

/** A text inside the drawing. What XML cannot hold is left out. */
// eslint-disable-next-line no-control-regex -- the control characters are what is taken out
const OUTSIDE_XML = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]/g;
const escaped = (text: string): string => text.replace(OUTSIDE_XML, '').replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;').replaceAll("'", '&#39;');

const roughly = (text: string, size: number): number => text.length * size * 0.56;

type Fits = (text: string) => boolean;

/** The words of a text on lines that fit; a word too long for one has a line of its own. */
function wrapped(text: string, fits: Fits): string[] {
  const lines: string[] = [];
  let line = '';
  for (const word of text.split(/\s+/)) {
    const longer = line ? `${line} ${word}` : word;
    if (!line || fits(longer)) line = longer;
    else {
      lines.push(line);
      line = word;
    }
  }
  return [...lines, line];
}

/** A line with dots at its end, short enough for them. */
function dotted(line: string, fits: Fits): string {
  let kept = line;
  while (kept && !fits(`${kept}…`)) kept = kept.slice(0, -1);
  return `${kept.trimEnd()}…`;
}

interface Type {
  size: number;
  weight: number;
  color: string;
}

class Pen {
  readonly palette: MapPalette;
  readonly words: MapWords;
  private readonly width: (text: string, size: number, weight: number) => number;

  constructor({ palette, words, measure = roughly }: MapDrawing) {
    this.palette = palette;
    this.words = words;
    this.width = measure;
  }

  /** `text` on lines that fit in a card, `most` at most; the last one ends with dots when there is more. */
  lines(text: string, { size, weight }: Type, { most = 1, room = INSIDE }: { most?: number; room?: number } = {}): string[] {
    const fits = (line: string): boolean => this.width(line, size, weight) <= room;
    const all = wrapped(text, fits);
    const kept = all.slice(0, most);
    const last = kept.pop() ?? '';
    return [...kept, all.length <= most && fits(last) ? last : dotted(last, fits)];
  }

  write(text: string, { x, y, end = false }: { x: number; y: number; end?: boolean }, { size, weight, color }: Type): string {
    return `<text x="${x}" y="${y}" font-size="${size}" font-weight="${weight}" fill="${color}"${end ? ' text-anchor="end"' : ''}>${escaped(text)}</text>`;
  }

  get title(): Type {
    return { size: 13.5, weight: 600, color: this.palette.text };
  }
  get small(): Type {
    return { size: 11.5, weight: 400, color: this.palette.dim };
  }
}

const faded = (isDimmed: boolean, drawn: string): string => (isDimmed ? `<g opacity="${FADED}">${drawn}</g>` : drawn);
const box = ({ x, y, height }: PlacedCard, { stroke, fill, dashes = '' }: { stroke: string; fill: string; dashes?: string }): string => `<rect x="${x}" y="${y}" width="${CARD_WIDTH}" height="${height}" rx="10" fill="${fill}" stroke="${stroke}"${dashes}/>`;

type Kind<K extends SeenNode['node']['kind']> = Extract<SeenNode['node'], { kind: K }>;

function sessionCard(pen: Pen, card: PlacedCard, { owner }: Kind<'session'>): string {
  const { palette, small, title, words } = pen;
  const { x, y, height, seen } = card;
  const color = palette.states[owner.state];
  const end = x + CARD_WIDTH - 12;
  const project = pen.lines(owner.project.name, small, { room: INSIDE - 90 });
  return [
    box(card, { stroke: owner.state === 'stopped' ? palette.border : color, fill: palette.card, dashes: seen.isDimmed ? DASHES : '' }),
    `<circle cx="${x + 16}" cy="${y + 17}" r="4" fill="${color}"/>`,
    pen.write(ROW_STATE_WORDS[owner.state], { x: x + 26, y: y + 21 }, { ...small, weight: 600, color }),
    pen.write(project.join(''), { x: end, y: y + 21, end: true }, small),
    ...pen.lines(owner.title, title, { most: 2 }).map((line, index) => pen.write(line, { x: x + 12, y: y + 45 + index * 17 }, title)),
    pen.write(pen.lines(belongs(owner).join(' · '), small).join(''), { x: x + 12, y: y + 88 }, small),
    pen.write([words.cli(owner.cli), ...figures(owner, words)].join(' · '), { x: x + 12, y: y + height - 11 }, small),
    owner.memory === null ? '' : pen.write(words.bytes(owner.memory), { x: end, y: y + height - 11, end: true }, small),
  ].join('');
}

function questionCard(pen: Pen, card: PlacedCard, { question }: Kind<'question'>): string {
  const { palette, small, title, words } = pen;
  const { x, y, height } = card;
  return [
    box(card, { stroke: palette.asked, fill: palette.card, dashes: DASHES }),
    pen.write(pen.lines(question.agent.name, small).join(''), { x: x + 12, y: y + 21 }, small),
    ...pen.lines(`“${question.text}”`, title, { most: 2 }).map((line, index) => pen.write(line, { x: x + 12, y: y + 41 + index * 17 }, title)),
    pen.write(questionFacts(question, words).join(' · '), { x: x + 12, y: y + height - 11 }, small),
  ].join('');
}

function thingCard(pen: Pen, card: PlacedCard, { thing }: Kind<'thing'>): string {
  const { palette, small, title, words } = pen;
  const { x, y, seen } = card;
  return [
    box(card, { stroke: palette.border, fill: palette.card, dashes: seen.isDimmed ? DASHES : '' }),
    pen.write(pen.lines(thing.name, title).join(''), { x: x + 12, y: y + 23 }, title),
    pen.write(pen.lines([thing.place, ...thingFacts(thing, words)].filter(Boolean).join(' · '), small).join(''), { x: x + 12, y: y + 42 }, small),
  ].join('');
}

function cardOf(pen: Pen, card: PlacedCard): string {
  const { node, isVeiled, isDimmed } = card.seen;
  if (isVeiled) return box(card, { stroke: pen.palette.border, fill: 'none', dashes: DASHES }) + pen.write(VEILED, { x: card.x + 12, y: card.y + 22 }, pen.small);
  if (node.kind === 'session') return faded(isDimmed, sessionCard(pen, card, node));
  return faded(isDimmed, node.kind === 'question' ? questionCard(pen, card, node) : thingCard(pen, card, node));
}

const LINES = { session: 'started', question: 'asked', thing: 'made' } as const;

/** The curve of an arrow. */
const curveOf = ({ x1, y1, x2, y2 }: Pick<PlacedLine, 'x1' | 'y1' | 'x2' | 'y2'>): string => `M${x1} ${y1}C${(x1 + x2) / 2} ${y1} ${(x1 + x2) / 2} ${y2} ${x2} ${y2}`;

function arrow({ palette }: Pen, line: PlacedLine): string {
  const { kind } = line.to.seen.node;
  const color = palette[LINES[kind]];
  const { x2, y2 } = line;
  const drawn = `<path d="${curveOf({ ...line, x2: x2 - 3 })}" fill="none" stroke="${color}" stroke-width="1.8"${kind === 'question' ? DASHES : ''}/><path d="M${x2 - 10} ${y2 - 4}L${x2 - 3} ${y2}L${x2 - 10} ${y2 + 4}z" fill="${color}"/>`;
  return faded(line.to.seen.isDimmed || line.from?.seen.isDimmed === true, drawn);
}

function originMark(pen: Pen, { root, y }: PlacedOrigin): string {
  const type = { ...pen.small, size: 12, weight: 600 };
  const name = pen.lines(originName(root), type, { room: ORIGIN_WIDTH - 26 }).join('');
  return faded(root.seen.isDimmed, `<rect x="0" y="${y}" width="${ORIGIN_WIDTH}" height="${ORIGIN_HEIGHT}" rx="17" fill="${pen.palette.card}"/>${pen.write(name, { x: 14, y: y + 21 }, type)}`);
}

const projectTitle = (pen: Pen, { project, y, sessions, isDimmed }: PlacedProject): string => faded(isDimmed, pen.write(`${project.name} · ${counted(sessions, 'session')}`, { x: 0, y: y + 17 }, { size: 15, weight: 700, color: pen.palette.text }));

function mapSvg({ cards, origins, lines, projects, width, height }: MapLayout, drawing: MapDrawing): string {
  const pen = new Pen(drawing);
  const [w, h] = [Math.ceil(width) + 2 * MARGIN, Math.ceil(height) + 2 * MARGIN];
  const ground = `<rect x="${-MARGIN}" y="${-MARGIN}" width="${w}" height="${h}" fill="${drawing.palette.ground}"/>`;
  const drawn = [...lines.map((line) => arrow(pen, line)), ...projects.map((project) => projectTitle(pen, project)), ...origins.map((origin) => originMark(pen, origin)), ...cards.map((card) => cardOf(pen, card))];
  const style = drawing.style ? `<style>${drawing.style}</style>` : '';
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="${-MARGIN} ${-MARGIN} ${w} ${h}" font-family="${escaped(FONT)}"><title>Session map</title>${style}${ground}${drawn.join('')}</svg>`;
}

export { curveOf, mapSvg };
export type { MapDrawing, MapPalette };
