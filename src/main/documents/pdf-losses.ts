// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What writing a PDF would lose. The editor saves by appending to the file (an incremental update), so the file as it was must
// be at the head of the new one, and among the objects written again only those the user's changes explain may differ: the
// rules of prototypes of the PDF editor, checked on public files.
import { createHash } from 'node:crypto';
import { PDFArray, PDFDict, PDFDocument, PDFName, PDFStream } from '@cantoo/pdf-lib';
import type { PDFObject } from '@cantoo/pdf-lib';
import type { DocumentChange } from '../../../shared/src/document-protocol';
import type { LossContext } from './losses';
import { lostParts } from './parts';

type Changes = ReadonlySet<DocumentChange>;

const load = (bytes: Uint8Array, password: string | undefined) => PDFDocument.load(bytes, { updateMetadata: false, ...(password && { password }) });

const dictOf = (object: PDFObject): PDFDict | null => {
  if (object instanceof PDFStream) return object.dict;
  return object instanceof PDFDict ? object : null;
};

const named = (dict: PDFDict, key: string): string => dict.get(PDFName.of(key))?.toString() ?? '';

/** An object as text with the keys of its dictionaries in order: a writer may put them in any. */
function canonical(object: PDFObject): string {
  if (object instanceof PDFDict) {
    const entries = object.entries().map(([key, value]) => `${key.toString()} ${canonical(value)}`);
    return `<<${entries.toSorted((a, b) => a.localeCompare(b)).join(' ')}>>`;
  }
  if (object instanceof PDFArray) return `[${object.asArray().map(canonical).join(' ')}]`;
  if (!(object instanceof PDFStream)) return object.toString();
  return canonical(object.dict) + createHash('sha256').update(object.getContents()).digest('base64');
}

async function objectsOf(bytes: Uint8Array, password: string | undefined) {
  const document = await load(bytes, password);
  const objects = new Map(document.context.enumerateIndirectObjects().map(([ref, object]) => [ref.toString(), object]));
  const info = document.context.trailerInfo.Info?.toString();
  return { objects, info };
}

/** The keys that differ between the two forms of a dictionary. */
function changedKeys(before: PDFDict, after: PDFDict): string[] {
  const keys = new Set([...before.keys(), ...after.keys()]);
  const at = (dict: PDFDict, key: PDFName): string => {
    const value = dict.get(key);
    return value ? canonical(value) : '';
  };
  return [...keys].filter((key) => at(before, key) !== at(after, key)).map((key) => key.decodeText());
}

const ANY: readonly DocumentChange[] = ['annotations', 'form', 'pages'];

// Which keys of the structure may be written again, and by which of the user's changes.
const KEYS_OF: Readonly<Record<string, Readonly<Record<string, readonly DocumentChange[]>>>> = {
  '/Page': { Annots: ANY, Rotate: ['pages'], Parent: ['pages'], Group: ['pages'] },
  '/Pages': { Kids: ['pages'], Count: ['pages'], Parent: ['pages'] },
  '/Catalog': { PageLabels: ['pages'], AcroForm: ['form', 'pages'], StructTreeRoot: ANY, MarkInfo: ANY },
};

const has = (changes: Changes, wanted: readonly DocumentChange[]): boolean => wanted.some((change) => changes.has(change));

/** Objects that are the user's own, or that draw them: annotations, form fields, appearances and the tree that tags them. */
function isAnnotationOrField(dict: PDFDict): boolean {
  const type = named(dict, 'Type');
  if (['/Annot', '/StructTreeRoot', '/StructElem'].includes(type) || named(dict, 'Subtype') === '/Form') return true;
  return ['FT', 'Rect', 'Fields', 'XFA', 'DR', 'Nums'].some((key) => dict.has(PDFName.of(key)));
}

function explainedObject(before: PDFObject, after: PDFObject | undefined, changes: Changes): boolean {
  if (!after) return changes.has('pages');
  const was = dictOf(before);
  const is = dictOf(after);
  // A list on its own (the annotations of a page, the kids of a node).
  if (!was || !is) return has(changes, ANY);
  const allowed = KEYS_OF[named(was, 'Type')];
  if (allowed) return changedKeys(was, is).every((key) => has(changes, allowed[key] ?? []));
  return isAnnotationOrField(was) && has(changes, ANY);
}

function startsWith(after: Uint8Array, before: Uint8Array): boolean {
  return after.length >= before.length && Buffer.from(after.buffer, after.byteOffset, before.length).equals(before);
}

export async function pdfLosses(before: Uint8Array, after: Uint8Array, context: LossContext): Promise<string[]> {
  if (!startsWith(after, before)) return ['The file would be written again from the start, which can drop parts of it and breaks its signatures'];
  const changes: Changes = new Set(context.changes);
  const was = await objectsOf(before, context.password);
  const is = await objectsOf(after, context.password);
  const print = (objects: ReadonlyMap<string, PDFObject>) => new Map([...objects].map(([name, object]) => [name, canonical(object)]));
  const lost = lostParts(print(was.objects), print(is.objects), (name) => {
    const object = was.objects.get(name);
    // The document's information (producer, date) is the writer's to say.
    return name === was.info || (object !== undefined && explainedObject(object, is.objects.get(name), changes));
  });
  return lost.length ? [`${lost.length} part(s) of the document that you did not change would not be kept`] : [];
}
