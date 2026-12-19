// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// stage-item.ts: item.md, the file the factory writes for the stages to read: the work item as quoted data. The header says
// what the item is and where it comes from; the body is quoted line by line, so that nothing in it can pass for the
// factory's own words.

import type { WorkItem, WorkProvenance } from '../../common/factory/types';

/** A header value is one line. */
const oneLine = (text: string): string => text.replace(/\s+/g, ' ').trim();

function provenanceLine(provenance: WorkProvenance): string {
  const parts = [
    ...(provenance.author === undefined ? [] : [`author ${oneLine(provenance.author)}`]),
    ...(provenance.authorAssociation === undefined ? [] : [`association ${oneLine(provenance.authorAssociation)}`]),
    ...(provenance.labeledBy === undefined ? [] : [`labeled by ${oneLine(provenance.labeledBy)}`]),
    `trusted: ${provenance.trusted ? 'yes' : 'no'}`,
  ];
  return `PROVENANCE: ${parts.join(', ')}`;
}

/** item.md: title, source and url, the provenance, then the body quoted with "> ". */
function itemFile(item: WorkItem): string {
  const header = [
    `ITEM: ${oneLine(item.title)}`,
    `SOURCE: ${item.source}`,
    `KEY: ${oneLine(item.key)}`,
    ...(item.url === undefined ? [] : [`URL: ${oneLine(item.url)}`]),
    provenanceLine(item.provenance),
  ];
  const quoted = item.body.split(/\r?\n/).map((line) => (line === '' ? '>' : `> ${line}`));
  return `${header.join('\n')}\n\n## Body\n\n${quoted.join('\n')}\n`;
}

export { itemFile };
