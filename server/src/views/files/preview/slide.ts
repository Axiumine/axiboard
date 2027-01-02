// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What one slide of a presentation says: its title, its text with the levels of its bullets, its tables as Markdown and
// the pictures it uses. Where things stand on the slide is not kept: a terminal draws no layout.
import { escaped } from './html-markdown';
import { tokensOf, type Token } from './markup';

export interface SlideContent {
  readonly title: string;
  readonly markdown: string;
  /** The relationship ids of its pictures, in order. */
  readonly pictures: readonly string[];
}

interface Paragraph {
  level: number;
  text: string;
  bullet: boolean | undefined;
}

/** What is being read: a shape or a cell of a table, with its paragraphs. */
interface Box {
  /** The kind of its placeholder: 'title', 'body'…; undefined for a text box. */
  placeholder: string | undefined;
  readonly paragraphs: Paragraph[];
}

/** Placeholders that say nothing of the slide: its number, date, header and footer. */
const FURNITURE: ReadonlySet<string> = new Set(['sldNum', 'dt', 'ftr', 'hdr', 'sldImg']);
const TITLES: ReadonlySet<string> = new Set(['title', 'ctrTitle']);
/** The deepest level of a bullet PowerPoint has. */
const MOST_LEVEL = 8;
/** Text boxes and subtitles are no list. */
const PLAIN: ReadonlySet<string | undefined> = new Set([undefined, 'subTitle']);

type Open = Extract<Token, { kind: 'open' }>;

function lineOf(paragraph: Paragraph, plain: boolean): string {
  const bullet = paragraph.bullet ?? !plain;
  const words = escaped(paragraph.text);
  return bullet ? `${'  '.repeat(paragraph.level)}- ${words}` : words;
}

const textOf = ({ paragraphs }: Box): string =>
  paragraphs
    .map(({ text }) => text)
    .join(' ')
    .trim();

class Reader {
  private box: Box | undefined;
  private paragraph: Paragraph | undefined;
  private rows: string[][] = [];
  private written = false;
  private title = '';
  private readonly blocks: string[] = [];
  private readonly pictures: string[] = [];

  open({ name, attributes }: Open): void {
    if (name === 'p:sp' || name === 'a:tc') this.box = { placeholder: name === 'a:tc' ? 'cell' : undefined, paragraphs: [] };
    else if (name === 'p:ph' && this.box) this.box.placeholder = attributes.get('type') ?? 'body';
    else if (name === 'a:p') this.paragraph = { level: 0, text: '', bullet: undefined };
    else if (name === 'a:tr') this.rows.push([]);
    else if (name === 'a:blip') this.pictures.push(String(attributes.get('r:embed')));
    else this.run(name, attributes);
  }

  private run(name: string, attributes: ReadonlyMap<string, string>): void {
    if (!this.paragraph) return;
    if (name === 'a:t') this.written = true;
    else if (name === 'a:br') this.paragraph.text += ' ';
    else if (name === 'a:pPr') this.paragraph.level = Math.min(MOST_LEVEL, Math.max(0, Number(attributes.get('lvl') ?? 0)));
    else if (name === 'a:buNone') this.paragraph.bullet = false;
    else if (name === 'a:buChar' || name === 'a:buAutoNum') this.paragraph.bullet = true;
  }

  text(text: string): void {
    if (this.written && this.paragraph) this.paragraph.text += text;
  }

  close(name: string): void {
    if (name === 'a:t') this.written = false;
    else if (name === 'a:p') this.endParagraph();
    else if (name === 'a:tc') this.endCell();
    else if (name === 'p:sp') this.endShape();
    else if (name === 'a:tbl') this.endTable();
  }

  private endParagraph(): void {
    if (this.paragraph?.text.trim()) this.box?.paragraphs.push(this.paragraph);
    this.paragraph = undefined;
  }

  private endCell(): void {
    if (this.box) this.rows.at(-1)?.push(textOf(this.box));
    this.box = undefined;
  }

  private endShape(): void {
    const box = this.box;
    this.box = undefined;
    if (!box?.paragraphs.length || FURNITURE.has(String(box.placeholder))) return;
    if (TITLES.has(String(box.placeholder))) this.title = textOf(box);
    else this.blocks.push(box.paragraphs.map((paragraph) => lineOf(paragraph, PLAIN.has(box.placeholder))).join('\n'));
  }

  private endTable(): void {
    const [head, ...rest] = this.rows;
    this.rows = [];
    if (!head) return;
    const row = (cells: readonly string[]): string => `| ${cells.map(escaped).join(' | ')} |`;
    this.blocks.push([row(head), row(head.map(() => '---')), ...rest.map(row)].join('\n'));
  }

  done(): SlideContent {
    return { title: this.title, markdown: this.blocks.join('\n\n'), pictures: this.pictures };
  }
}

export function readSlide(xml: string): SlideContent {
  const reader = new Reader();
  for (const token of tokensOf(xml)) {
    if (token.kind === 'text') reader.text(token.text);
    else if (token.kind === 'close') reader.close(token.name);
    else {
      reader.open(token);
      if (token.closed) reader.close(token.name);
    }
  }
  return reader.done();
}
