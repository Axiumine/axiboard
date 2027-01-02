// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A PDF as the text of its pages, each read when it is asked for. Pictures, layout and scans are not read.
import { openPdf, type PdfFile } from './pdf-file';
import { readPage, type Page, type PageRead } from './pdf-page';
import { isDict, isList, nameOf, type PdfDict, type PdfValue } from './pdf-syntax';

export interface Pdf {
  readonly pages: number;
  /** The text of a page, counted from 0; '' for one with none, as a scan. */
  readonly read: (page: number) => PageRead;
}

const MOST_PAGES = 5000;

interface Walk {
  readonly file: PdfFile;
  readonly pages: Page[];
  readonly seen: Set<PdfDict>;
}

const NO_RESOURCES: PdfDict = new Map();

/** The pages under a node of the tree, with the resources it passes down. */
function walk(found: Walk, value: PdfValue | undefined, inherited: PdfDict): void {
  const node = found.file.follow(value);
  if (!isDict(node) || found.seen.has(node) || found.pages.length >= MOST_PAGES) return;
  found.seen.add(node);
  const own = found.file.follow(node.get('Resources'));
  const resources = isDict(own) ? own : inherited;
  const kids = found.file.follow(node.get('Kids'));
  if (isList(kids)) for (const kid of kids) walk(found, kid, resources);
  else found.pages.push({ resources, contents: node.get('Contents') });
}

export function readPdf(bytes: Buffer): Pdf {
  const file = openPdf(bytes);
  const catalog = file.objects().findLast((value) => isDict(value) && nameOf(value.get('Type')) === 'Catalog');
  const found: Walk = { file, pages: [], seen: new Set() };
  if (isDict(catalog)) walk(found, catalog.get('Pages'), NO_RESOURCES);
  if (!found.pages.length) throw new Error('The pages of this PDF cannot be read.');
  return {
    pages: found.pages.length,
    read: (at) => {
      const page = found.pages[at];
      return page ? readPage(file, page) : { text: '', cut: false };
    },
  };
}
