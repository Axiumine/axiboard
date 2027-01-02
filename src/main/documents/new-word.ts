// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A new Word document: an empty one, or one written from Markdown. The smallest parts Word needs, with the styles of
// headings, code and quotes and the numbering of lists; no library, and nothing of anybody's in it.
import { strToU8, zipSync } from 'fflate';
import { marked } from 'marked';
import type { Token, Tokens } from 'marked';

const W = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"';
const HEAD = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>';
const REL = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const MAIN = 'application/vnd.openxmlformats-officedocument.wordprocessingml';

const escape = (text: string): string => text.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;');

interface Look {
  bold?: boolean;
  italic?: boolean;
  strike?: boolean;
  code?: boolean;
}

/** What the document gathers while it is written: its links. */
interface Writing {
  links: string[];
}

/** `content` in an element, or nothing at all when there is none. */
const wrapped = (element: string, content: string): string => (content ? `<${element}>${content}</${element}>` : '');

function run(text: string, look: Look): string {
  const properties = [look.code ? '<w:rStyle w:val="CodeChar"/>' : '', look.bold ? '<w:b/>' : '', look.italic ? '<w:i/>' : '', look.strike ? '<w:strike/>' : ''].join('');
  return `<w:r>${wrapped('w:rPr', properties)}<w:t xml:space="preserve">${escape(text)}</w:t></w:r>`;
}

const LOOKS: Readonly<Record<string, Look>> = { strong: { bold: true }, em: { italic: true }, del: { strike: true } };

function inline(writing: Writing, tokens: readonly Token[], look: Look = {}): string {
  return tokens.map((token) => piece(writing, token, look)).join('');
}

function linked(writing: Writing, token: Tokens.Link, look: Look): string {
  // Only an address of the web or of mail becomes a link of the document.
  if (!/^(?:https?:|mailto:)/i.test(token.href)) return inline(writing, token.tokens, look);
  writing.links.push(token.href);
  return `<w:hyperlink r:id="link${writing.links.length}">${inline(writing, token.tokens, look)}</w:hyperlink>`;
}

function piece(writing: Writing, token: Token, look: Look): string {
  if (token.type === 'br') return '<w:r><w:br/></w:r>';
  if (token.type === 'codespan') return run((token as Tokens.Codespan).text, { ...look, code: true });
  if (token.type === 'link') return linked(writing, token as Tokens.Link, look);
  const nested = (token as Tokens.Generic).tokens;
  if (nested) return inline(writing, nested, { ...look, ...LOOKS[token.type] });
  return run('text' in token && typeof token.text === 'string' ? token.text : token.raw, look);
}

const paragraph = (content: string, style = '', list?: { numbering: number; level: number }): string => {
  const numbered = list ? `<w:numPr><w:ilvl w:val="${list.level}"/><w:numId w:val="${list.numbering}"/></w:numPr>` : '';
  const properties = (style ? `<w:pStyle w:val="${style}"/>` : '') + numbered;
  return `<w:p>${wrapped('w:pPr', properties)}${content}</w:p>`;
};

const BULLETS = 1;
const NUMBERS = 2;

function list(writing: Writing, token: Tokens.List, level: number): string {
  const numbering = token.ordered ? NUMBERS : BULLETS;
  return token.items
    .map((item) => {
      const own = item.tokens.filter((one) => one.type !== 'list');
      const inner = item.tokens.filter((one): one is Tokens.List => one.type === 'list');
      return paragraph(inline(writing, own), '', { numbering, level }) + inner.map((one) => list(writing, one, Math.min(level + 1, 8))).join('');
    })
    .join('');
}

function cell(writing: Writing, content: Tokens.TableCell, header: boolean): string {
  return `<w:tc><w:tcPr><w:tcW w:w="0" w:type="auto"/></w:tcPr>${paragraph(inline(writing, content.tokens, { bold: header }))}</w:tc>`;
}

function table(writing: Writing, token: Tokens.Table): string {
  const row = (cells: Tokens.TableCell[], header: boolean): string => `<w:tr>${cells.map((one) => cell(writing, one, header)).join('')}</w:tr>`;
  const grid = token.header.map(() => '<w:gridCol/>').join('');
  return `<w:tbl><w:tblPr><w:tblStyle w:val="TableGrid"/><w:tblW w:w="5000" w:type="pct"/></w:tblPr><w:tblGrid>${grid}</w:tblGrid>${row(token.header, true)}${token.rows.map((cells) => row(cells, false)).join('')}</w:tbl>${paragraph('')}`;
}

const code = (token: Tokens.Code): string =>
  token.text
    .split('\n')
    .map((line) => paragraph(run(line, {}), 'Code'))
    .join('');

type Block = (writing: Writing, token: Token) => string;

const BLOCKS: Readonly<Record<string, Block>> = {
  heading: (writing, token) => paragraph(inline(writing, (token as Tokens.Heading).tokens), `Heading${(token as Tokens.Heading).depth}`),
  paragraph: (writing, token) => paragraph(inline(writing, (token as Tokens.Paragraph).tokens)),
  list: (writing, token) => list(writing, token as Tokens.List, 0),
  table: (writing, token) => table(writing, token as Tokens.Table),
  code: (_writing, token) => code(token as Tokens.Code),
  blockquote: (writing, token) => (token as Tokens.Blockquote).tokens.map((one) => (one.type === 'paragraph' ? paragraph(inline(writing, (one as Tokens.Paragraph).tokens), 'Quote') : block(writing, one))).join(''),
  hr: () => '<w:p><w:pPr><w:pBdr><w:bottom w:val="single" w:sz="6" w:space="1" w:color="auto"/></w:pBdr></w:pPr></w:p>',
  space: () => '',
};

function block(writing: Writing, token: Token): string {
  const write = BLOCKS[token.type];
  return write ? write(writing, token) : paragraph(run(token.raw.trim(), {}));
}

const style = (id: string, name: string, properties: string, type = 'paragraph'): string => `<w:style w:type="${type}" w:styleId="${id}"><w:name w:val="${name}"/>${type === 'paragraph' ? '<w:basedOn w:val="Normal"/><w:qFormat/>' : ''}${properties}</w:style>`;

const HEADING_SIZES = [32, 28, 26, 24, 22, 22];

function styles(): string {
  const headings = HEADING_SIZES.map((size, at) => style(`Heading${at + 1}`, `heading ${at + 1}`, `<w:pPr><w:keepNext/><w:spacing w:before="240" w:after="80"/><w:outlineLvl w:val="${at}"/></w:pPr><w:rPr><w:b/><w:sz w:val="${size}"/></w:rPr>`)).join('');
  const mono = '<w:rFonts w:ascii="Courier New" w:hAnsi="Courier New" w:cs="Courier New"/>';
  const border = (side: string): string => `<w:${side} w:val="single" w:sz="4" w:space="0" w:color="auto"/>`;
  const grid = `<w:tblPr><w:tblBorders>${['top', 'left', 'bottom', 'right', 'insideH', 'insideV'].map(border).join('')}</w:tblBorders></w:tblPr>`;
  return [
    `${HEAD}<w:styles ${W}><w:docDefaults><w:rPrDefault><w:rPr><w:sz w:val="22"/></w:rPr></w:rPrDefault><w:pPrDefault><w:pPr><w:spacing w:after="120"/></w:pPr></w:pPrDefault></w:docDefaults>`,
    '<w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/><w:qFormat/></w:style>',
    headings,
    style('Code', 'Code', `<w:pPr><w:spacing w:after="0"/></w:pPr><w:rPr>${mono}<w:sz w:val="20"/></w:rPr>`),
    style('Quote', 'Quote', '<w:pPr><w:ind w:left="567"/></w:pPr><w:rPr><w:i/></w:rPr>'),
    style('CodeChar', 'Code Char', `<w:rPr>${mono}</w:rPr>`, 'character'),
    style('TableGrid', 'Table Grid', grid, 'table'),
    '</w:styles>',
  ].join('');
}

function numbering(): string {
  const levels = (format: string, text: (level: number) => string): string => Array.from({ length: 9 }, (_, level) => `<w:lvl w:ilvl="${level}"><w:start w:val="1"/><w:numFmt w:val="${format}"/><w:lvlText w:val="${text(level)}"/><w:pPr><w:ind w:left="${720 * (level + 1)}" w:hanging="360"/></w:pPr></w:lvl>`).join('');
  const abstract = (id: number, body: string): string => `<w:abstractNum w:abstractNumId="${id}">${body}</w:abstractNum>`;
  const number = (id: number): string => `<w:num w:numId="${id}"><w:abstractNumId w:val="${id}"/></w:num>`;
  return `${HEAD}<w:numbering ${W}>${abstract(
    BULLETS,
    levels('bullet', () => '•'),
  )}${abstract(
    NUMBERS,
    levels('decimal', (level) => `%${level + 1}.`),
  )}${number(BULLETS)}${number(NUMBERS)}</w:numbering>`;
}

const relationship = (id: string, type: string, target: string, outside = false): string => `<Relationship Id="${id}" Type="${REL}/${type}" Target="${escape(target)}"${outside ? ' TargetMode="External"' : ''}/>`;

const relationships = (list_: string): string => `${HEAD}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${list_}</Relationships>`;

const override = (part: string, type: string): string => `<Override PartName="/word/${part}.xml" ContentType="${MAIN}.${type}+xml"/>`;

const contentTypes = [
  HEAD,
  '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">',
  '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/>',
  override('document', 'document.main'),
  override('styles', 'styles'),
  override('numbering', 'numbering'),
  '</Types>',
].join('');

function pack(body: string, links: readonly string[]): Buffer {
  const page = '<w:sectPr><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1417" w:right="1134" w:bottom="1134" w:left="1134" w:header="708" w:footer="708" w:gutter="0"/></w:sectPr>';
  const outward = links.map((href, at) => relationship(`link${at + 1}`, 'hyperlink', href, true)).join('');
  const parts = {
    '[Content_Types].xml': contentTypes,
    '_rels/.rels': relationships(relationship('document', 'officeDocument', 'word/document.xml')),
    'word/document.xml': `${HEAD}<w:document ${W}><w:body>${body}${page}</w:body></w:document>`,
    'word/styles.xml': styles(),
    'word/numbering.xml': numbering(),
    'word/_rels/document.xml.rels': relationships(relationship('styles', 'styles', 'styles.xml') + relationship('numbering', 'numbering', 'numbering.xml') + outward),
  };
  return Buffer.from(zipSync(Object.fromEntries(Object.entries(parts).map(([name, text]) => [name, strToU8(text)]))));
}

export const emptyWordDocument = (): Buffer => pack(paragraph(''), []);

/** @public The Workboard's Word widget, a later step of its plan, writes an agent's Markdown with it. */
export function wordFromMarkdown(markdown: string): Buffer {
  const writing: Writing = { links: [] };
  const body = marked
    .lexer(markdown)
    .map((token) => block(writing, token))
    .join('');
  return pack(body || paragraph(''), writing.links);
}
