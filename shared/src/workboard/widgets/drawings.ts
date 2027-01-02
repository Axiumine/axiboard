// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// drawings.ts — the widgets that show a drawing kept as a file of its own: a diagram, placed by itself from what it is made
// of, and a layout, drawn element by element.
//
// Shared with the phone app (@axiboard/shared): no DOM, no Node.
import { record, string } from '../fields';
import { BOARD_EXT, projectPath } from '../paths';
import type { WidgetData, WidgetDef } from './widget';
import { textOf } from './widget';

const fileCheck = record({ path: projectPath }, { root: string(4000, 1) });
const checkOf =
  (id: string) =>
  (data: WidgetData): string | null =>
    fileCheck(data, id) ?? (textOf(data, 'path').endsWith(BOARD_EXT) ? null : `${id}.path must be a ${BOARD_EXT} file`);
const nameOf = (data: WidgetData): string => (textOf(data, 'path').split(/[\\/]/).at(-1) ?? '').replace(BOARD_EXT, '');
const linked = (data: WidgetData): string => `[${nameOf(data)}](<${textOf(data, 'path')}>)`;

const diagram: WidgetDef<'diagram'> = {
  id: 'diagram',
  title: 'Diagram',
  about: 'A flow of boxes and arrows, placed by itself and kept as a file',
  group: 'content',
  icon: 'diagram',
  size: [480, 360],
  min: [200, 140],
  version: 1,
  check: checkOf('diagram'),
  summary: nameOf,
  markdown: linked,
  agent: {
    fields: 'name, with outline ("- A\\n  - B") or nodes [{id,text,shape?}] and edges [{from,to,label?}]; or path of one that is there',
    keys: ['name', 'outline', 'nodes', 'edges', 'layout', 'path', 'root'],
    changes: ['outline', 'nodes', 'edges'],
    example: {
      add: 'diagram',
      name: 'publish',
      nodes: [
        { id: 'a', text: 'Write' },
        { id: 'b', text: 'Approved?', shape: 'diamond' },
      ],
      edges: [{ from: 'a', to: 'b' }],
    },
  },
  edits: 'beside',
};

const layout: WidgetDef<'layout'> = {
  id: 'layout',
  title: 'Layout',
  about: 'A drawing (wireframe, board of shapes) kept as a file of its own and shown as one widget',
  group: 'content',
  icon: 'layout',
  size: [420, 320],
  min: [200, 140],
  version: 1,
  check: checkOf('layout'),
  summary: nameOf,
  markdown: linked,
  agent: {
    fields: 'name and elements (add and connect ops, drawing kinds only, at from 0,0); or path of one that is there',
    keys: ['name', 'elements', 'path', 'root'],
    changes: ['elements'],
    example: { add: 'layout', name: 'login', elements: [{ add: 'shape', shape: 'rect', text: 'Log in', at: [0, 0], size: [200, 48] }] },
  },
  edits: 'beside',
};

export { diagram, layout };
