// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The key of a piece of work and the id of a job.
import type { FactorySource } from './types';

const SOURCES: readonly string[] = ['plan', 'todo', 'issue'];
const SLUG_WORDS = 4;
const SLUG_LENGTH = 40;

/** `<source>:<id>`, unique within a project. */
function workItemKey(source: FactorySource, id: string): string {
  return `${source}:${id}`;
}

/** The source and the id of a key, or null when it is not one. */
function parseWorkItemKey(key: string): { source: FactorySource; id: string } | null {
  const colon = key.indexOf(':');
  const source = key.slice(0, colon);
  const id = key.slice(colon + 1);
  if (colon < 0 || id === '' || !SOURCES.includes(source)) return null;
  return { source: source as FactorySource, id };
}

/** `007-add-csv-export`: the sequence number and at most four ascii words of the title. */
function jobId(seq: number, title: string): string {
  const words = title
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((word) => word !== '')
    .slice(0, SLUG_WORDS);
  const cut = words.join('-').slice(0, SLUG_LENGTH);
  const slug = cut.endsWith('-') ? cut.slice(0, -1) : cut;
  return `${String(seq).padStart(3, '0')}-${slug === '' ? 'untitled' : slug}`;
}

export { workItemKey, parseWorkItemKey, jobId };
