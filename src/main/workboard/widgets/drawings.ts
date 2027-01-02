// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The widgets that show a drawing kept as a file (.workboard.json), on the computer: the file is made new under workboard/,
// and one that is there is changed only with the version that was read.
import { readBoardFile, writeBoardFile, type BoardFile } from '../../../../shared/src/workboard/file';
import { diagramElements, type DiagramSource } from '../../../../shared/src/workboard/layout/diagram';
import { BOARD_EXT } from '../../../../shared/src/workboard/paths';
import type { NewElement } from '../../../../shared/src/workboard/types';
import type { DrawingRead } from '../../../../shared/src/workboard/widgets/requests';
import { textOf, type WidgetData } from '../../../../shared/src/workboard/widgets/widget';
import { createFile, readFile, replaceFile, type WorkboardFolder, type Replaced } from '../files';
import { WorkboardError } from '../error';
import { chosen, listFiles, orNull, rootOf } from './files';
import type { Fields, MadeWidget, WidgetPart, WidgetPlace } from './part';

const MOST_BYTES = 4 * 1024 * 1024;

const fail = (message: string): never => {
  throw new WorkboardError(message);
};

/** What a kind of drawing file is made from, of what was given. */
interface Kind {
  folder: WorkboardFolder;
  /** The file for what is given, with what the file there holds for what is not. */
  build(fields: Fields, before: BoardFile | null): Pick<BoardFile, 'elements' | 'diagram'>;
}

/** The source of a diagram as given: an outline takes the place of nodes and edges, and the other way round. */
function sourceOf({ outline, nodes, edges }: Fields, before: DiagramSource | undefined): unknown {
  if (outline !== undefined) return { outline, ...(nodes !== undefined && { nodes }), ...(edges !== undefined && { edges }) };
  const kept = before && 'nodes' in before ? before : undefined;
  return { ...kept, ...(nodes !== undefined && { nodes }), ...(edges !== undefined && { edges }) };
}

const diagramKind: Kind = {
  folder: 'diagrams',
  build(fields, before) {
    const { layout } = fields;
    if (layout !== undefined && layout !== 'flowchart') return fail('A diagram has one "layout" for now: flowchart. Leave it out.');
    const source = sourceOf(fields, before?.diagram);
    const { elements, error } = diagramElements(source);
    return elements ? { elements, diagram: source as DiagramSource } : fail(`${error}.`);
  },
};

const layoutKind: Kind = {
  folder: 'layouts',
  build({ elements }) {
    if (!Array.isArray(elements) || elements.length === 0) return fail('A layout needs "elements": a list of add and connect ops.');
    return { elements: elements as NewElement[] };
  },
};

/** The text of a file, once what is in it is a file of a board. */
function textFor(file: BoardFile): string {
  const text = writeBoardFile(file);
  const read = readBoardFile(text);
  return read.ok ? text : fail(read.error);
}

function fileAt(place: WidgetPlace, data: WidgetData): { file: BoardFile; version: string } | { missing: true } | { error: string } {
  const found = orNull(() => readFile(rootOf(place, data), textOf(data, 'path'), MOST_BYTES));
  if (!found) return { missing: true };
  const read = readBoardFile(found.bytes.toString('utf8'));
  return read.ok ? { file: read.file, version: found.version } : { error: read.error };
}

function readDrawing(place: WidgetPlace, data: WidgetData): DrawingRead {
  const found = fileAt(place, data);
  if (!('file' in found)) return found;
  const { elements, diagram } = found.file;
  return { elements, version: found.version, ...(diagram && { diagram }) };
}

/** A file of this kind that is there already. */
function recalled(place: WidgetPlace, fields: Fields): MadeWidget {
  const data = chosen(place, fields);
  if (!textOf(data, 'path').endsWith(BOARD_EXT)) return fail(`A drawing is a ${BOARD_EXT} file.`);
  const found = fileAt(place, data);
  return 'error' in found ? fail(found.error) : { data };
}

function makeDrawing(kind: Kind, place: WidgetPlace, fields: Fields): MadeWidget {
  if (fields['path'] !== undefined) return recalled(place, fields);
  const given = typeof fields['name'] === 'string' ? fields['name'].replace(BOARD_EXT, '') : '';
  const text = textFor({ name: given, ...kind.build(fields, null) });
  const file = createFile(place.project.root, { folder: kind.folder, name: given, ext: BOARD_EXT, bytes: text });
  return { data: { path: file }, file };
}

function rewriteDrawing(kind: Kind, place: WidgetPlace, data: WidgetData, fields: Fields): Replaced {
  const { version } = fields;
  if (typeof version !== 'string') return fail('Say which "version" of the file you read.');
  const found = fileAt(place, data);
  if (!('file' in found)) return fail('error' in found ? found.error : 'The file of this widget is not there any more.');
  const text = textFor({ name: found.file.name, ...kind.build(fields, found.file) });
  return replaceFile(rootOf(place, data), textOf(data, 'path'), text, version);
}

/** The diagrams are the drawings of their folder; the others are layouts. */
const isOf = (kind: Kind, path: string): boolean => path.endsWith(BOARD_EXT) && path.includes('workboard/diagrams/') === (kind.folder === 'diagrams');

const partOf = (kind: Kind): WidgetPart => ({
  read: readDrawing,
  list: (place, query) => listFiles(place, query, (path) => isOf(kind, path)),
  make: (place, fields) => makeDrawing(kind, place, fields),
  rewrite: (place, data, fields) => rewriteDrawing(kind, place, data, fields),
});

export const diagramPart = partOf(diagramKind);
export const layoutPart = partOf(layoutKind);
