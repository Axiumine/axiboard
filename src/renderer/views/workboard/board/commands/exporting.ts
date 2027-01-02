// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// exporting.ts — a board, or what is chosen of it, as a file: PNG, SVG, Markdown or a board file; and a board file brought
// in as a new board.
import { checkElement } from '../../../../../../shared/src/workboard/check';
import { bare } from '../../../../../../shared/src/workboard/copying';
import { boardMarkdown } from '../../../../../../shared/src/workboard/export-md';
import { boardSvg } from '../../../../../../shared/src/workboard/export-svg';
import { LIMITS } from '../../../../../../shared/src/workboard/limits';
import type { BoardElement, NewElement } from '../../../../../../shared/src/workboard/types';
import type { Kit } from '../kit';
import { tell } from '../session/select';
import type { Shelf } from '../shelf/shelf';
import { withContents } from './edit';

export type ExportKind = 'png' | 'svg' | 'markdown' | 'board';

const FORMAT = 'axiboard-workboard';
const MOST_PIXELS = 16_000;

const exported = (kit: Kit): BoardElement[] => (kit.ui.getState().selection.size > 0 ? withContents(kit) : kit.store.doc.all());

async function pictures(kit: Kit, elements: readonly BoardElement[]): Promise<Map<string, string>> {
  const paths = [...new Set(elements.flatMap((element) => (element.kind === 'image' ? [element.props.path] : [])))];
  const read = await Promise.all(paths.map(async (path) => [path, await kit.assets.get(path)] as const));
  return new Map(read.flatMap(([path, data]) => (data ? [[path, data]] : [])));
}

async function drawing(kit: Kit, elements: readonly BoardElement[]) {
  const colors = kit.engine.paint();
  return colors ? boardSvg(elements, kit.store.doc.all(), { colors, pictures: await pictures(kit, elements) }) : null;
}

/** The SVG painted on a canvas, at twice its size and no larger than the most. */
async function png(svg: string, width: number, height: number): Promise<Blob | null> {
  const url = URL.createObjectURL(new Blob([svg], { type: 'image/svg+xml' }));
  try {
    const image = new Image();
    image.src = url;
    await image.decode();
    const scale = Math.min(2, MOST_PIXELS / Math.max(width, height));
    const canvas = Object.assign(document.createElement('canvas'), { width: Math.round(width * scale), height: Math.round(height * scale) });
    canvas.getContext('2d')?.drawImage(image, 0, 0, canvas.width, canvas.height);
    return await new Promise((done) => canvas.toBlob(done, 'image/png'));
  } finally {
    URL.revokeObjectURL(url);
  }
}

async function boardContent(kit: Kit, elements: readonly BoardElement[]): Promise<Blob> {
  const { name, paper } = kit.store.board;
  const kept = elements.map(bare);
  const assets = Object.fromEntries(await pictures(kit, elements));
  return new Blob([`${JSON.stringify({ format: FORMAT, version: 1, name, paper, elements: kept, assets }, null, 1)}\n`], { type: 'application/json' });
}

const MAKERS: Readonly<Record<ExportKind, { ext: string; make: (kit: Kit, elements: readonly BoardElement[]) => Promise<Blob | null> }>> = {
  markdown: { ext: '.md', make: (kit, elements) => Promise.resolve(new Blob([boardMarkdown(kit.store.board.name, elements)], { type: 'text/markdown' })) },
  board: { ext: '.workboard.json', make: boardContent },
  svg: {
    ext: '.svg',
    make: async (kit, elements) => {
      const made = await drawing(kit, elements);
      return made && new Blob([made.svg], { type: 'image/svg+xml' });
    },
  },
  png: {
    ext: '.png',
    make: async (kit, elements) => {
      const made = await drawing(kit, elements);
      return made && png(made.svg, made.width, made.height);
    },
  },
};

export async function exportBoard(kit: Kit, kind: ExportKind): Promise<void> {
  const { ext, make } = MAKERS[kind];
  const content = await make(kit, exported(kit)).catch(() => null);
  const name = kit.store.board.name.replace(/[\\/:*?"<>|]+/g, ' ').trim() || 'board';
  if (content) kit.host.saveFile(`${name}${ext}`, content);
  else tell(kit, 'The board could not be exported.');
}

interface BoardFile {
  name: string;
  elements: NewElement[];
  assets: Record<string, string>;
}

function parse(text: string): BoardFile | null {
  try {
    const value = JSON.parse(text) as { format?: unknown; name?: unknown; elements?: unknown; assets?: unknown };
    if (value.format !== FORMAT || !Array.isArray(value.elements) || value.elements.length > LIMITS.elements) return null;
    const elements = value.elements.flatMap((one) => {
      const checked = checkElement(one);
      return checked.ok ? [checked.element] : [];
    });
    return { name: typeof value.name === 'string' ? value.name : 'Imported board', elements, assets: typeof value.assets === 'object' && value.assets ? (value.assets as Record<string, string>) : {} };
  } catch {
    return null;
  }
}

/** Keeps the pictures of a file in this project; their paths here. */
async function keepAssets(kit: Kit, assets: Record<string, string>): Promise<Map<string, string>> {
  const paths = new Map<string, string>();
  for (const [path, data] of Object.entries(assets)) {
    if (!data.startsWith('data:image/')) continue;
    const bytes = Uint8Array.from(atob(data.slice(data.indexOf(',') + 1)), (sign) => sign.charCodeAt(0));
    const answer = await kit.host.addAsset(kit.projectId, path.split('/').at(-1) ?? 'picture.png', bytes);
    if (!('error' in answer)) paths.set(path, answer.path);
  }
  return paths;
}

const repathed = (element: NewElement, paths: ReadonlyMap<string, string>): NewElement => (element.kind === 'image' ? { ...element, props: { ...element.props, path: paths.get(element.props.path) ?? element.props.path } } : element);

async function bringIn(kit: Kit, shelf: Shelf, file: File): Promise<void> {
  const read = parse(await file.text());
  if (!read) {
    tell(kit, `${file.name} is not a board file.`);
    return;
  }
  const made = await kit.host.manage(kit.projectId, { do: 'create', name: read.name });
  if ('error' in made || !made.board) {
    tell(kit, 'error' in made ? made.error : 'The board could not be made.');
    return;
  }
  const paths = await keepAssets(kit, read.assets);
  for (let from = 0; from < read.elements.length; from += LIMITS.ops) {
    const ops = read.elements.slice(from, from + LIMITS.ops).map((element) => ({ op: 'put' as const, element: repathed(element, paths) }));
    const answer = await kit.host.change(kit.projectId, made.board.id, ops);
    if (!answer.ok) tell(kit, answer.error);
  }
  shelf.show(made.board.id);
}

export function importBoard(kit: Kit, shelf: Shelf): void {
  const input = Object.assign(document.createElement('input'), { type: 'file', accept: '.json,application/json' });
  input.addEventListener('change', () => {
    const file = input.files?.[0];
    if (file) void bringIn(kit, shelf, file);
  });
  input.click();
}
