// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// read_guide: short pages on how to use Axiboard, shipped with the app (templates/agent-guide). Every session may read
// them. A page is asked by its name, and only one of the list is ever read.

import fs from 'node:fs';
import path from 'node:path';
import { asset } from '../app-paths';
import { refuse } from '../session-control-messages';
import { READS, schema, text, type Tool } from '../tool-schema';

export const GUIDE_TOOL: Tool = {
  name: 'read_guide',
  description: 'Short pages on how to use Axiboard. Without "page": their names and titles. With it: that page.',
  inputSchema: schema({ page: text('A name of the list.', { minLength: 0, maxLength: 60 }) }),
  annotations: READS,
};

const EXTENSION = '.md';

const guideFolder = (): string => asset('templates', 'agent-guide');

const pageNames = (folder: string): string[] =>
  fs
    .readdirSync(folder)
    .filter((file) => file.endsWith(EXTENSION))
    .map((file) => file.slice(0, -EXTENSION.length))
    .sort((a, b) => a.localeCompare(b));

const contentOf = (folder: string, name: string): string => fs.readFileSync(path.join(folder, name + EXTENSION), 'utf8');

/** The first line of a page, without the sign of a heading. */
const titleOf = (content: string): string => (content.split('\n', 1)[0] ?? '').replace(/^#\s*/, '').trim();

export function readGuide(page: string | undefined, folder: string = guideFolder()): { pages: { page: string; title: string }[] } | { page: string; text: string } {
  const names = pageNames(folder);
  if (page === undefined) return { pages: names.map((name) => ({ page: name, title: titleOf(contentOf(folder, name)) })) };
  if (!names.includes(page)) refuse(`There is no page "${page}". The pages are: ${names.join(', ')}.`);
  return { page, text: contentOf(folder, page) };
}
