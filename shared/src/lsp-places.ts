// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The places a language server answers, whatever their shape: one or several, a Location or a LocationLink. No DOM, no Node.
import { isList, isRecord } from './is-record';

/** A place in a file: line and character count from 0. */
interface LspPlace {
  file: string;
  line: number;
  character: number;
}

/** Where a location's range starts: the name itself first, then the whole of what is declared. */
function startOf(entry: Record<string, unknown>): Record<string, unknown> | null {
  const range = entry['targetSelectionRange'] || entry['targetRange'] || entry['range'];
  if (!isRecord(range)) return null;
  const start = range['start'];
  return isRecord(start) ? start : null;
}

/** `response` (Location | Location[] | LocationLink[] | null) as places; `toPath` makes a path of a URI. */
function lspPlaces(response: unknown, toPath: (uri: string) => string): LspPlace[] {
  const list: readonly unknown[] = isList(response) ? response : [response];
  return list.flatMap((entry) => {
    if (!isRecord(entry)) return [];
    const uri = entry['targetUri'] || entry['uri'];
    const start = startOf(entry);
    if (typeof uri !== 'string' || !start) return [];
    return [{ file: toPath(uri), line: Number(start['line']), character: Number(start['character']) }];
  });
}

/** A file as a list of places names it: its name in the editor's own folder, else its last two folders. */
function shortFile(here: string | null | undefined, file: string): string {
  const path = file.replaceAll('\\', '/');
  const own = (here ?? '').replaceAll('\\', '/');
  const folder = own.slice(0, own.lastIndexOf('/') + 1);
  const rest = folder && path.startsWith(folder) ? path.slice(folder.length) : '';
  return rest && !rest.includes('/') ? rest : path.split('/').slice(-3).join('/');
}

export type { LspPlace };
export { lspPlaces, shortFile };
