// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Code intelligence for a paired device (remote-code.ts): what a symbol of a file is, where it is defined and
// used, and its rename. The language server answers, else the code graph, as in the desktop's editor. Only for
// a file of a project's folder, with the checks a device's read and save make; nothing outside is named.

import fs from 'fs';
import path from 'path';
import { resolveProjectEntry, isViewableFile, previewType, sha1Hex } from '../project-files';
import { devicePlaces, hoverText, serverPlaces, type FilePlace } from './device-places';
import { carryOut, listOf, planOf, type RenamePlan } from './rename-plan';
import type { Formatter } from './device-format';
import type { DeviceSessions } from './device-sessions';
import type { HeadlessLsp, OpenFile } from './headless';
import type { LspUnavailable } from './manager-context';
import { findDefinitionInGraph } from './graph-definition';
import { countUsagesInGraph, findRelativesInGraph, findUsagesInGraph, type GraphNavigationDeps } from './graph-navigation';
import type { CodeRelatedAnswer, CodeRelation, CodeRenameAnswer, CodeRenameAt, CodeSymbolAnswer, CodeSymbolAt, CodeUsageCounts } from '../../../shared/src/remote/dto-code';

/** What the language servers and the code graph give (app/lsp-wiring.ts). */
export interface CodeHost {
  sessions: Pick<DeviceSessions, 'of' | 'onProblems' | 'gone'>;
  graph: GraphNavigationDeps;
  formatter: Formatter;
}

export interface DeviceCodeDeps {
  /** The client of the device that asks. */
  lsp: Pick<HeadlessLsp, 'open'>;
  graph: GraphNavigationDeps;
  /** The folders whose files a device may manage: the projects' and the attached ones. */
  roots: () => string[];
  /** A file took another name: its unsaved text goes with it. */
  onMoved?: (move: { from: string; to: string }) => void;
}

interface Target {
  file: string;
  disk: string;
}

/** The file a device names, if it may read and save it as text; else why not. */
export function targetOf({ roots }: Pick<DeviceCodeDeps, 'roots'>, root: string, relativePath: string): Target | { error: string } {
  if (!roots().includes(root)) return { error: 'Not a folder of a project' };
  try {
    const { resolved } = resolveProjectEntry(root, relativePath);
    const stat = fs.statSync(resolved);
    if (!stat.isFile() || !isViewableFile(resolved, stat) || !['text', 'html'].includes(previewType(resolved))) return { error: 'This is not a text file' };
    return { file: path.join(root, relativePath), disk: fs.readFileSync(resolved, 'utf8') };
  } catch {
    return { error: 'The file does not exist' };
  }
}

/** Why no language server answers for a file, in the words a device shows. */
export function noServerNote({ unavailable, label }: LspUnavailable): string {
  const server = `The ${label ?? ''} language server`.replace('  ', ' ');
  const notes: Record<LspUnavailable['unavailable'], string> = {
    'no-server': 'There is no language server for this kind of file.',
    'switched-off': 'Language servers are switched off on the computer.',
    'outside-project': 'No language server: the file is not in a project.',
    off: `${server} is off for this project.`,
    'not-installed': `${server} is not installed on the computer.`,
    'too-many': 'Too many language servers are running on the computer: close some files there.',
  };
  return notes[unavailable];
}

const positionParams = (open: OpenFile, at: { line: number; character: number }) => ({ textDocument: { uri: open.uri }, position: { line: at.line, character: at.character } });

interface Heard {
  hover: unknown;
  definitions: FilePlace[];
  usages: FilePlace[] | null;
  canRename: boolean;
}

async function askServer(open: OpenFile, at: CodeSymbolAt): Promise<Heard> {
  const { capabilities } = open;
  const ask = (able: unknown, method: string, extra: object = {}) => (able ? open.request(method, { ...positionParams(open, at), ...extra }).catch(() => null) : Promise.resolve(null));
  const hover = await ask(capabilities.hoverProvider, 'textDocument/hover');
  const definitions = serverPlaces(await ask(capabilities.definitionProvider, 'textDocument/definition'));
  const usages = await ask(capabilities.referencesProvider, 'textDocument/references', { context: { includeDeclaration: false } });
  return { hover, definitions, usages: usages === null ? null : serverPlaces(usages), canRename: !!capabilities.renameProvider };
}

/** The graph's definition and usages of the name, for what the server did not say; lines from 0. */
async function askGraph(graph: GraphNavigationDeps, file: string, at: CodeSymbolAt, wanted: { definitions: boolean; usages: boolean }) {
  const places = (found: { line: number; column?: number; file: string }[]): FilePlace[] => found.map((p) => ({ file: p.file, line: Math.max(0, p.line - 1), character: Math.max(0, (p.column ?? 1) - 1) }));
  const word = at.word ?? '';
  const definitions = wanted.definitions && word ? await findDefinitionInGraph(graph, file, word).catch(() => null) : null;
  const usages = wanted.usages && word ? await findUsagesInGraph(graph, file, { word, line: at.line + 1 }).catch(() => null) : null;
  return {
    definitions: definitions && 'locations' in definitions ? places(definitions.locations) : null,
    usages: usages && 'locations' in usages ? places(usages.locations) : null,
  };
}

/** The server's places, else the graph's: `usages` undefined when neither knows. */
async function placesOf({ graph }: DeviceCodeDeps, file: string, at: CodeSymbolAt, heard: Heard | null): Promise<{ definitions: FilePlace[]; usages: FilePlace[] | undefined }> {
  const server = heard ?? { definitions: [], usages: null };
  const found = await askGraph(graph, file, at, { definitions: !server.definitions.length, usages: !server.usages });
  return {
    definitions: server.definitions.length ? server.definitions : (found.definitions ?? []),
    usages: server.usages ?? found.usages ?? undefined,
  };
}

/** What only a server gives, or why none answered. */
function fromServer(got: { answer: Heard } | { unavailable: LspUnavailable }, roots: string[]): Pick<CodeSymbolAnswer, 'hover' | 'source' | 'note' | 'canRename'> {
  if ('unavailable' in got) return { hover: '', source: 'graph', note: noServerNote(got.unavailable), canRename: false };
  return { hover: hoverText(got.answer.hover, roots), source: 'server', canRename: got.answer.canRename };
}

async function symbolAt(deps: DeviceCodeDeps, root: string, relativePath: string, at: CodeSymbolAt): Promise<CodeSymbolAnswer> {
  const target = targetOf(deps, root, relativePath);
  if ('error' in target) return { ok: false, error: target.error };
  const text = at.text ?? target.disk;
  const got = await deps.lsp.open(target.file, text, (open) => askServer(open, at));
  const { definitions, usages } = await placesOf(deps, target.file, at, 'answer' in got ? got.answer : null);
  const roots = deps.roots();
  const own = { file: target.file, text };
  return {
    ok: true,
    ...fromServer(got, roots),
    definitions: devicePlaces(roots, definitions, own),
    ...(usages ? { usages: devicePlaces(roots, usages, own) } : {}),
  };
}

async function serverPlan(deps: DeviceCodeDeps, target: Target, at: CodeRenameAt): Promise<{ plan: RenamePlan } | { error: string }> {
  const got = await deps.lsp.open(target.file, target.disk, async (open) => {
    if (!open.capabilities.renameProvider) return { error: 'This language server cannot rename' };
    const answer = await open.request('textDocument/rename', { ...positionParams(open, at), newName: at.name }).catch(() => undefined);
    if (answer === undefined) return { error: 'The language server cannot rename this' };
    const plan = planOf(answer);
    return plan ? { plan } : { error: 'This rename also makes or deletes files: do it on the computer.' };
  });
  return 'unavailable' in got ? { error: noServerNote(got.unavailable) } : got.answer;
}

/** The files a rename of the saved file would change, and their edits; or why it cannot be made. */
async function planned(deps: DeviceCodeDeps, root: string, relativePath: string, at: CodeRenameAt): Promise<{ plan: RenamePlan; list: CodeRenameAnswer } | { error: string }> {
  const target = targetOf(deps, root, relativePath);
  if ('error' in target) return target;
  if (/[\r\n]/.test(at.name) || !at.name.trim()) return { error: 'Enter a name on one line' };
  if (sha1Hex(Buffer.from(target.disk)) !== at.version) return { error: 'The file changed on the computer: open it again.' };
  const got = await serverPlan(deps, target, at);
  return 'error' in got ? got : { plan: got.plan, list: listOf(deps.roots(), got.plan, at.outside === true) };
}

/**
 * Without `token`: the files the rename would change. With the token of that list: the same rename made, as
 * the desktop's editor makes one in files it has not open. Outside the projects' folders only for a device that
 * says it shows those files too (`outside`), to a user who agreed to them.
 */
async function rename(deps: DeviceCodeDeps, root: string, relativePath: string, at: CodeRenameAt): Promise<CodeRenameAnswer> {
  const made = await planned(deps, root, relativePath, at);
  if ('error' in made) return { ok: false, error: made.error };
  if (!made.list.ok || !at.token) return made.list;
  if (at.token !== made.list.token) return { ok: false, error: 'The files changed meanwhile: start the rename again.' };
  return carryOut(made.plan, made.list, deps.onMoved ?? (() => {}));
}

/** How a relation is asked of a server; it has no question for what a symbol implements. */
const ASKED: Partial<Record<CodeRelation, { able: string; method: string }>> = {
  implementations: { able: 'implementationProvider', method: 'textDocument/implementation' },
  type: { able: 'typeDefinitionProvider', method: 'textDocument/typeDefinition' },
};
const NONE: Record<CodeRelation, string> = {
  implementations: 'No implementation found.',
  type: 'No type declaration found: it needs a language server.',
  supers: 'It implements or extends nothing.',
};

async function serverRelated({ lsp }: DeviceCodeDeps, { file, text }: { file: string; text: string }, at: CodeSymbolAt, relation: CodeRelation): Promise<FilePlace[]> {
  const asked = ASKED[relation];
  if (!asked) return [];
  const got = await lsp.open(file, text, (open) => (open.capabilities[asked.able] ? open.request(asked.method, positionParams(open, at)).catch(() => null) : Promise.resolve(null))).catch(() => null);
  return got && 'answer' in got ? serverPlaces(got.answer) : [];
}

async function graphRelated({ graph }: DeviceCodeDeps, file: string, at: CodeSymbolAt, relation: CodeRelation): Promise<FilePlace[]> {
  if (relation === 'type' || !at.word) return [];
  const found = await findRelativesInGraph(graph, file, { word: at.word, line: at.line + 1 }, relation).catch(() => null);
  return found && 'locations' in found ? found.locations.map((place) => ({ file: place.file, line: Math.max(0, place.line - 1), character: Math.max(0, place.column - 1) })) : [];
}

/** What implements the symbol, its type, or what it implements: from the server, else from the code graph. */
async function related(deps: DeviceCodeDeps, root: string, relativePath: string, { relation, ...at }: CodeSymbolAt & { relation: CodeRelation }): Promise<CodeRelatedAnswer> {
  const target = targetOf(deps, root, relativePath);
  if ('error' in target) return { ok: false, error: target.error };
  const own = { file: target.file, text: at.text ?? target.disk };
  const fromServer = await serverRelated(deps, own, at, relation);
  const places = fromServer.length ? fromServer : await graphRelated(deps, target.file, at, relation);
  return places.length ? { ok: true, found: devicePlaces(deps.roots(), places, own) } : { ok: true, note: NONE[relation] };
}

/** How many symbols use each one the file declares; none for a file the code graph does not have. */
async function usageCounts(deps: DeviceCodeDeps, root: string, relativePath: string): Promise<CodeUsageCounts> {
  const target = targetOf(deps, root, relativePath);
  const counts = 'error' in target ? null : await countUsagesInGraph(deps.graph, target.file);
  return { symbols: counts && 'symbols' in counts ? counts.symbols.map(({ name, line, users, implementers }) => ({ name, line, users, implementers })) : [] };
}

export function createDeviceCode(deps: DeviceCodeDeps) {
  return {
    related: (root: string, relativePath: string, at: CodeSymbolAt & { relation: CodeRelation }) => related(deps, root, relativePath, at),
    usageCounts: (root: string, relativePath: string) => usageCounts(deps, root, relativePath),
    symbolAt: (root: string, relativePath: string, at: CodeSymbolAt) => symbolAt(deps, root, relativePath, at),
    rename: (root: string, relativePath: string, at: CodeRenameAt) => rename(deps, root, relativePath, at),
  };
}
