// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// files.ts — the widgets that show a file: the file is the only place where its content is, and the widget says which one.
//
// Shared with the phone app (@axiboard/shared): no DOM, no Node.
import { record, string } from '../fields';
import { projectPath } from '../paths';
import type { WidgetData, WidgetDef } from './widget';
import { textOf } from './widget';

/** `root` is a folder attached to the project, by its path; without it, the file is in the project's own folder. */
const fileCheck = record({ path: projectPath }, { root: string(4000, 1) });
const nameOf = (data: WidgetData): string => textOf(data, 'path').split(/[\\/]/).at(-1) ?? '';
const linked = (data: WidgetData): string => `[${nameOf(data)}](<${textOf(data, 'path')}>)`;

const markdown: WidgetDef<'markdown'> = {
  id: 'markdown',
  title: 'Markdown document',
  about: 'A .md file, to read on the board and to write in',
  group: 'documents',
  icon: 'note',
  size: [380, 320],
  min: [200, 120],
  version: 1,
  check: (data) => fileCheck(data, 'markdown') ?? (/\.(?:md|mdx|markdown)$/i.test(textOf(data, 'path')) ? null : 'markdown.path must be a .md file'),
  summary: nameOf,
  markdown: linked,
  agent: { fields: 'name and text for a new file, or path of one that is there', keys: ['name', 'text', 'path', 'root'], changes: ['text'], example: { add: 'markdown', name: 'brief', text: '# Brief\n- [ ] Logo' } },
  edits: 'place',
};

const file: WidgetDef<'file'> = {
  id: 'file',
  title: 'File',
  about: 'Any file of the project, to open from here',
  group: 'documents',
  icon: 'file',
  size: [280, 120],
  min: [160, 72],
  version: 1,
  check: (data) => fileCheck(data, 'file'),
  summary: nameOf,
  markdown: linked,
  agent: { fields: 'path of a file that is there', keys: ['path', 'root'], changes: [], example: { add: 'file', path: 'docs/flow.html' } },
  edits: 'beside',
};

export { file, markdown };
