// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What writing a Word document would lose, by the rules of the prototype of the editor: every part and relationship stays,
// what is not XML stays byte for byte, the parts around the text keep all they had, the text's parts keep their marks
// (comments, notes, fields, revisions, drawings, tables…) and no id is used twice.
import { createHash } from 'node:crypto';
import type { DocumentChange } from '../../../shared/src/document-protocol';
import type { LossContext } from './losses';
import { elementsOf, isXmlPart, partsOf } from './ooxml';
import type { XmlElement } from './ooxml';
import { lostParts } from './parts';

/** The parts the user writes in: the text, what is around it on a page, the notes and the comments. */
const STORY = /^word\/(?:document|header\d*|footer\d*|footnotes|endnotes|comments(?:Extended|Ids|Extensible)?|people)\.xml$/;

// What must not become fewer in a story, and the change of the user that may take it away. None: nothing may.
const KEPT: Readonly<Record<string, DocumentChange | null>> = {
  sectPr: null,
  sdt: null,
  fldChar: null,
  instrText: null,
  fldSimple: null,
  commentRangeStart: 'comments',
  commentRangeEnd: 'comments',
  commentReference: 'comments',
  comment: 'comments',
  footnoteReference: null,
  endnoteReference: null,
  footnote: null,
  endnote: null,
  bookmarkStart: null,
  ins: 'review',
  del: 'review',
  moveFrom: 'review',
  moveTo: 'review',
  oMath: null,
  oMathPara: null,
  object: null,
  drawing: null,
  pict: null,
  chart: null,
  relIds: null,
  AlternateContent: null,
  tbl: null,
  hyperlink: 'links',
  altChunk: null,
  txbxContent: null,
};

const REVISIONS: ReadonlySet<string> = new Set(['ins', 'del', 'moveFrom', 'moveTo', 'rPrChange', 'pPrChange', 'tblPrChange', 'trPrChange', 'tcPrChange', 'sectPrChange', 'numberingChange']);
const VOLATILE = /\}(?:paraId|textId|Ignorable)=/;

/** Whether an attribute (`{namespace}local=value`) is the id of a mark of Word's. */
function isWordId(attribute: string): boolean {
  const end = attribute.indexOf('}');
  return attribute.slice(0, end).includes('wordprocessingml') && attribute.startsWith('id=', end + 1);
}

/** An element as text, without what a writer may change with no loss. */
function print(element: XmlElement): string {
  const revision = element.local === 'ins' || element.local === 'del';
  const attributes = element.attributes.filter((attribute) => !VOLATILE.test(attribute) && !(revision && isWordId(attribute))).map((attribute) => (attribute.includes('}gfxdata=') ? attribute.replaceAll(/\s/g, '') : attribute));
  return `${element.name} ${attributes.join(' ')} ${element.text}`;
}

const counts = (values: readonly string[]): Map<string, number> => {
  const found = new Map<string, number>();
  for (const value of values) found.set(value, (found.get(value) ?? 0) + 1);
  return found;
};

/** Whether everything of `before` is still in `after`, as many times. */
function contains(after: readonly string[], before: readonly string[]): boolean {
  const there = counts(after);
  return [...counts(before)].every(([value, number]) => (there.get(value) ?? 0) >= number);
}

/** The kinds of mark that became fewer with no change of the user's to say why. */
function marksLost(before: readonly XmlElement[], after: readonly XmlElement[], changes: ReadonlySet<DocumentChange>): string[] {
  const was = counts(before.map((element) => element.local));
  const is = counts(after.map((element) => element.local));
  return Object.entries(KEPT)
    .filter(([mark, change]) => (is.get(mark) ?? 0) < (was.get(mark) ?? 0) && !(change && changes.has(change)))
    .map(([mark]) => mark);
}

/** Relationships stay; those of links may go with the links the user removed. */
function relationshipsKept(before: Uint8Array, after: Uint8Array, changes: ReadonlySet<DocumentChange>): boolean {
  const of = (bytes: Uint8Array) =>
    elementsOf(bytes)
      .filter((element) => !(changes.has('links') && element.attributes.some((attribute) => attribute.endsWith('/hyperlink'))))
      .map(print);
  return contains(of(after), of(before));
}

interface Compared {
  before: ReadonlyMap<string, Uint8Array>;
  after: ReadonlyMap<string, Uint8Array>;
  changes: ReadonlySet<DocumentChange>;
  /** The marks found missing, for the words to the user. */
  marks: Set<string>;
}

/** Whether the part may be other than it was. */
function explained({ before, after, changes, marks }: Compared, name: string): boolean {
  const was = before.get(name);
  const is = after.get(name);
  // The date and the writer of the file.
  if (name === 'docProps/core.xml') return true;
  if (!was || !is || !isXmlPart(name) || changes.size === 0) return false;
  if (name.endsWith('.rels')) return relationshipsKept(was, is, changes);
  const elements = elementsOf(was);
  const now = elementsOf(is);
  if (!STORY.test(name)) return contains(now.map(print), elements.map(print));
  const lost = marksLost(elements, now, changes);
  for (const mark of lost) marks.add(mark);
  return lost.length === 0;
}

const fingerprint = (name: string, bytes: Uint8Array): string => (isXmlPart(name) ? elementsOf(bytes).map(print).join('\n') : createHash('sha256').update(bytes).digest('base64'));

const prints = (parts: ReadonlyMap<string, Uint8Array>) => new Map([...parts].map(([name, bytes]) => [name, fingerprint(name, bytes)]));

/** The ids used twice among the elements that have to have their own: revisions, comments, bookmarks. */
function repeatedIds(parts: ReadonlyMap<string, Uint8Array>): number {
  const ids: string[] = [];
  for (const [name, bytes] of parts) {
    if (!STORY.test(name)) continue;
    for (const element of elementsOf(bytes)) {
      let kind: string | null = null;
      if (REVISIONS.has(element.local)) kind = 'revision';
      else if (element.local === 'comment' || element.local === 'bookmarkStart') kind = element.local;
      const id = kind && element.attributes.find(isWordId);
      if (id) ids.push(`${kind} ${id}`);
    }
  }
  return ids.length - new Set(ids).size;
}

const isStrict = (parts: ReadonlyMap<string, Uint8Array>): boolean => {
  const main = parts.get('word/document.xml');
  return !!main && new TextDecoder().decode(main.subarray(0, 4096)).includes('conformance="strict"');
};

function lossesIn(before: Uint8Array, after: Uint8Array, context: LossContext): string[] {
  const compared: Compared = { before: partsOf(before), after: partsOf(after), changes: new Set(context.changes), marks: new Set() };
  if (isStrict(compared.before)) return ['The document is in the strict form of the format, which would be written in the other one'];
  const losses: string[] = [];
  const parts = lostParts(prints(compared.before), prints(compared.after), (name) => explained(compared, name));
  if (parts.length) losses.push(compared.marks.size ? `Some of the document would not be kept (${[...compared.marks].join(', ')})` : `${parts.length} part(s) of the document would not be kept as they are`);
  if (repeatedIds(compared.after) > repeatedIds(compared.before)) losses.push('Two marks of the document would have the same number, which Word does not accept');
  return losses;
}

export const docxLosses = (before: Uint8Array, after: Uint8Array, context: LossContext): Promise<string[]> => Promise.resolve(lossesIn(before, after, context));
