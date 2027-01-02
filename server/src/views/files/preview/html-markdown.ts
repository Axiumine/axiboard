// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// An HTML page as Markdown with its structure: headings, lists, links, tables, code and pictures' words. A terminal has
// no engine for HTML: no style is applied and no script is run.
import { tokensOf, type Token } from './markup';
import { Pieces } from './pieces';

type Open = Extract<Token, { kind: 'open' }>;

/** What these hold is not text of the page. */
const SKIPPED: ReadonlySet<string> = new Set(['head', 'script', 'style', 'template', 'svg', 'noscript', 'iframe', 'object', 'select']);
const BLOCKS: ReadonlySet<string> = new Set(['p', 'div', 'section', 'article', 'header', 'footer', 'nav', 'main', 'aside', 'figure', 'figcaption', 'form', 'dl', 'dt', 'dd', 'details', 'summary', 'address', 'fieldset', 'body', 'html', 'caption']);
const MARKS: ReadonlyMap<string, string> = new Map(Object.entries({ strong: '**', b: '**', em: '*', i: '*', code: '`', kbd: '`', del: '~~', s: '~~' }));
const HEADING = /^h[1-6]$/;
/** Lists and quotes are set in no deeper than this: each line of a very deep one would be mostly its indent. */
const MOST_DEEP = 20;
/** A table that padded to its widest row would have more cells than this has each row as long as it is. */
const MOST_PADDED = 100_000;

export const escaped = (text: string): string => text.replace(/[\\`*_[\]<>|]/g, '\\$&');
const address = (href: string): string => href.replace(/ /g, '%20').replace(/\(/g, '%28').replace(/\)/g, '%29');

interface ListLevel {
  readonly ordered: boolean;
  count: number;
}

/** The text being written: blocks, and the line of the one not closed yet. */
class Page {
  private readonly blocks: string[] = [];
  private readonly line = new Pieces();
  private quotes = 0;
  private skipped = 0;
  private preformatted = 0;
  /** Inside a code span: what is there is written as it is. */
  private verbatim = 0;
  private readonly lists: ListLevel[] = [];
  private readonly links: { href: string; start: number }[] = [];
  private table: string[][] | null = null;
  /** The row of the cell being written: what is in a cell is its one line. */
  private cell: string[] | null = null;
  /** Tables inside a cell: their text is the cell's. */
  private inner = 0;

  text(written: string): void {
    if (this.skipped) return;
    if (this.preformatted) {
      this.line.add(written);
      return;
    }
    const words = written.replace(/\s+/g, ' ');
    const start = this.line.count === 0 || this.line.endsWith(' ');
    const kept = start ? words.trimStart() : words;
    this.line.add(this.verbatim ? kept : escaped(kept));
  }

  open(token: Open): void {
    const name = token.name.toLowerCase();
    // The end of the head may be left out: the body says it.
    if (name === 'body') this.skipped = 0;
    if (SKIPPED.has(name) && !token.closed) this.skipped += 1;
    if (this.skipped) return;
    if (this.preformatted) {
      if (name === 'br') this.line.add('\n');
      return;
    }
    this.start(name, token);
  }

  close(written: string): void {
    const name = written.toLowerCase();
    if (SKIPPED.has(name)) this.skipped = Math.max(0, this.skipped - 1);
    if (this.skipped) return;
    if (this.preformatted) {
      if (name === 'pre') this.endPre();
      return;
    }
    this.end(name);
  }

  done(): string {
    if (this.preformatted) this.endPre();
    this.endTable();
    this.flush();
    return this.blocks.join('\n\n');
  }

  /** What the start of these does; any other is a block or a mark. */
  private readonly openers: ReadonlyMap<string, (token: Open) => void> = new Map<string, (token: Open) => void>([
    [
      'a',
      ({ attributes }) => {
        this.links.push({ href: attributes.get('href') ?? '', start: this.line.count });
      },
    ],
    ['img', ({ attributes }) => this.picture(attributes)],
    ['br', () => this.flush()],
    ['ul', () => this.startList(false)],
    ['ol', () => this.startList(true)],
    ['li', () => this.startItem()],
    ['td', () => this.startCell()],
    ['th', () => this.startCell()],
    ['tr', () => this.startRow()],
  ]);

  private readonly closers: ReadonlyMap<string, () => void> = new Map([
    ['a', () => this.endLink()],
    ['ul', () => this.endList()],
    ['ol', () => this.endList()],
    ['li', () => this.flush()],
    ['td', () => this.closeCell()],
    ['th', () => this.closeCell()],
    ['tr', () => this.closeCell()],
    ['table', () => this.closeTable()],
    ['blockquote', () => this.endQuote()],
  ]);

  private start(name: string, token: Open): void {
    const opener = this.openers.get(name);
    const mark = MARKS.get(name);
    if (opener) opener(token);
    else if (mark === undefined) this.startBlock(name);
    else {
      this.verbatim += Number(mark === '`');
      this.line.add(mark);
    }
  }

  private startBlock(name: string): void {
    this.flush();
    if (name === 'table') this.startTable();
    // Nothing else may cut a cell's line.
    else if (!this.cell) this.startOutside(name);
  }

  private startOutside(name: string): void {
    if (name === 'pre') this.preformatted += 1;
    else if (name === 'blockquote') this.quotes += 1;
    else if (name === 'hr') this.blocks.push('---');
    else if (HEADING.test(name)) this.line.add(`${'#'.repeat(Number(name.slice(1)))} `);
  }

  private startTable(): void {
    if (this.cell) this.inner += 1;
    else this.table = [];
  }

  private startCell(): void {
    if (this.inner) {
      this.flush();
      return;
    }
    // A cell's end may be left out.
    this.endCell();
    const row = this.table?.at(-1);
    if (!row) return;
    this.cell = row;
    this.line.take();
  }

  private startRow(): void {
    if (this.inner) {
      this.flush();
      return;
    }
    this.endCell();
    this.table?.push([]);
  }

  /** The end of a cell or of its row. */
  private closeCell(): void {
    if (this.inner) this.flush();
    else this.endCell();
  }

  private closeTable(): void {
    if (this.inner) this.inner -= 1;
    else this.endTable();
  }

  private end(name: string): void {
    const mark = MARKS.get(name);
    const closer = this.closers.get(name);
    if (mark !== undefined) {
      this.verbatim = Math.max(0, this.verbatim - Number(mark === '`'));
      this.line.trimEnd();
      this.line.add(mark);
    } else if (closer) closer();
    else if (HEADING.test(name) || BLOCKS.has(name)) this.flush();
  }

  private picture(attributes: ReadonlyMap<string, string>): void {
    const alt = attributes.get('alt') ?? '';
    const source = attributes.get('src') ?? '';
    if (source && !source.startsWith('data:')) this.line.add(`![${escaped(alt)}](${address(source)})`);
    else if (alt) this.line.add(escaped(`[picture: ${alt}]`));
  }

  private endLink(): void {
    const link = this.links.pop();
    if (!link?.href) return;
    // A link around blocks: what was written before its end is gone into one.
    const words = this.line.take(link.start).trim() || escaped(link.href);
    this.line.add(`[${words}](${address(link.href)})`);
  }

  private startList(ordered: boolean): void {
    this.flush();
    this.lists.push({ ordered, count: 0 });
  }

  private endList(): void {
    this.flush();
    this.lists.pop();
  }

  private startItem(): void {
    this.flush();
    if (this.cell) return;
    const list = this.lists.at(-1) ?? { ordered: false, count: 0 };
    list.count += 1;
    const mark = list.ordered ? `${list.count}.` : '-';
    this.line.add(`${'   '.repeat(Math.min(MOST_DEEP, Math.max(0, this.lists.length - 1)))}${mark} `);
  }

  private endCell(): void {
    if (!this.cell) return;
    this.cell.push(this.line.take().trim());
    this.cell = null;
  }

  private endTable(): void {
    this.endCell();
    const rows = (this.table ?? []).filter((row) => row.length > 0);
    this.table = null;
    const [head] = rows;
    if (!head) return;
    // Not spread into a call: a table of very many rows would be too many arguments.
    const width = rows.reduce((most, row) => Math.max(most, row.length), 0);
    const padded = rows.length * width > MOST_PADDED ? 0 : width;
    const written = (row: readonly string[], least: number): string => `| ${Array.from({ length: Math.max(row.length, least) }, (_, at) => row[at] ?? '').join(' | ')} |`;
    this.blocks.push(
      [
        written(head, width),
        written(
          Array.from({ length: width }, () => '---'),
          width,
        ),
        ...rows.slice(1).map((row) => written(row, padded)),
      ].join('\n'),
    );
  }

  private endQuote(): void {
    this.flush();
    this.quotes = Math.max(0, this.quotes - 1);
  }

  private endPre(): void {
    this.preformatted = 0;
    this.blocks.push(`\`\`\`\n${this.line.take().replace(/^\n/, '').replace(/\n$/, '')}\n\`\`\``);
  }

  private flush(): void {
    // A cell's text stays until the cell ends, its parts a space apart.
    if (this.cell) {
      if (this.line.count && !this.line.endsWith(' ')) this.line.add(' ');
      return;
    }
    const written = this.line.take().trimEnd();
    // An item or a heading with nothing in it is not one.
    if (written === '' || /^\s*(?:-|\d+\.|#+)$/.test(written)) return;
    this.blocks.push(`${'> '.repeat(Math.min(MOST_DEEP, this.quotes))}${written}`);
  }
}

export function htmlToMarkdown(source: string): string {
  const page = new Page();
  for (const token of tokensOf(source)) {
    if (token.kind === 'text') page.text(token.text);
    else if (token.kind === 'open') page.open(token);
    else page.close(token.name);
  }
  return page.done();
}
