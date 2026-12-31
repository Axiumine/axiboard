// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Code intelligence for a paired device (remote-code.ts): what a symbol of a file is, where it is defined and
// used, and its rename. The language server answers, else the code graph, as in the desktop's editor. Only for
// a file of a project's folder, with the checks a device's read and save make; nothing outside is named.

import { isUtf8 } from 'buffer';
import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import { resolveProjectEntry, isViewableFile, previewType, sha1Hex, MAX_PREVIEW_BYTES } from '../project-files';
import { writeFileEdits, type FileEdits, type TextEdit } from './apply-edits';
import { deviceFile, devicePlaces, hoverText, pathOfUri, serverPlaces, type FilePlace } from './device-places';
import type { HeadlessLsp, OpenFile } from './headless';
import type { LspUnavailable } from './manager-context';
import { findDefinitionInGraph } from './graph-definition';
import { findUsagesInGraph, type GraphNavigationDeps } from './graph-navigation';
import { isList, isRecord } from '../../common/unknown-values';
import type { CodeRenameAnswer, CodeRenameAt, CodeSymbolAnswer, CodeSymbolAt } from '../../../shared/src/remote/dto-code';

/** What the language servers and the code graph give (app/lsp-wiring.ts). */
export interface CodeHost {
  lsp: Pick<HeadlessLsp, 'open'>;
  graph: GraphNavigationDeps;
}

export interface DeviceCodeDeps extends CodeHost {
  /** The folders whose files a device may manage: the projects' and the attached ones. */
  roots: () => string[];
}

interface Target {
  file: string;
  disk: string;
}

/** The file a device names, if it may read and save it as text; else why not. */
function targetOf({ roots }: DeviceCodeDeps, root: string, relativePath: string): Target | { error: string } {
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

/** The edits of a file, as the server sends them. */
const areEdits = (value: unknown): value is TextEdit[] => isList(value) && value.length > 0;

/** A WorkspaceEdit's text edits by file; null when it also makes, renames or deletes files. */
function editsByFile(answer: unknown): FileEdits | null {
  const edit = isRecord(answer) ? answer : {};
  const out: FileEdits = {};
  const add = (uri: unknown, edits: unknown) => {
    const file = pathOfUri(uri);
    if (areEdits(edits)) out[file] = [...(out[file] ?? []), ...edits];
  };
  if (isRecord(edit.changes)) for (const [uri, edits] of Object.entries(edit.changes)) add(uri, edits);
  for (const change of isList(edit.documentChanges) ? edit.documentChanges : []) {
    if (!isRecord(change) || !isRecord(change.textDocument)) return null;
    add(change.textDocument.uri, change.edits);
  }
  return out;
}

/** What names one rename: the files and every change, so that only the list the user saw is applied. */
const tokenOf = (edits: FileEdits): string => crypto.createHash('sha256').update(JSON.stringify(edits)).digest('hex');

function filesOf(roots: string[], edits: FileEdits): CodeRenameAnswer {
  const files: NonNullable<CodeRenameAnswer['files']> = [];
  for (const [file, changes] of Object.entries(edits)) {
    const at = deviceFile(roots, file);
    if (!at) return { ok: false, error: 'This rename also changes files outside the project: do it on the computer.' };
    files.push({ ...at, edits: changes.length });
  }
  return files.length ? { ok: true, token: tokenOf(edits), files } : { ok: false, error: 'Nothing to rename here' };
}

async function serverEdits(deps: DeviceCodeDeps, target: Target, at: CodeRenameAt): Promise<{ edits: FileEdits } | { error: string }> {
  const got = await deps.lsp.open(target.file, target.disk, async (open) => {
    if (!open.capabilities.renameProvider) return { error: 'This language server cannot rename' };
    const answer = await open.request('textDocument/rename', { ...positionParams(open, at), newName: at.name }).catch(() => undefined);
    if (answer === undefined) return { error: 'The language server cannot rename this' };
    const edits = editsByFile(answer);
    return edits ? { edits } : { error: 'This rename also moves files: do it on the computer.' };
  });
  return 'unavailable' in got ? { error: noServerNote(got.unavailable) } : got.answer;
}

/** A file this can rewrite whole without damage, as a device's save writes it. */
function isEditable(file: string): boolean {
  const bytes = fs.readFileSync(file);
  return bytes.length <= MAX_PREVIEW_BYTES && isUtf8(bytes);
}

/** The files a rename of the saved file would change, and their edits; or why it cannot be made. */
async function planned(deps: DeviceCodeDeps, root: string, relativePath: string, at: CodeRenameAt): Promise<{ edits: FileEdits; list: CodeRenameAnswer } | { error: string }> {
  const target = targetOf(deps, root, relativePath);
  if ('error' in target) return target;
  if (/[\r\n]/.test(at.name) || !at.name.trim()) return { error: 'Enter a name on one line' };
  if (sha1Hex(Buffer.from(target.disk)) !== at.version) return { error: 'The file changed on the computer: open it again.' };
  const got = await serverEdits(deps, target, at);
  return 'error' in got ? got : { edits: got.edits, list: filesOf(deps.roots(), got.edits) };
}

/** The edits written, when every file can be rewritten without damage. */
function apply(deps: DeviceCodeDeps, edits: FileEdits, list: CodeRenameAnswer): CodeRenameAnswer {
  if (!Object.keys(edits).every(isEditable)) return { ok: false, error: 'A file is too large or is not UTF-8 text: rename on the computer.' };
  const written = writeFileEdits(edits, { folderOf: (file) => deviceFile(deps.roots(), file) });
  return 'error' in written ? { ok: false, error: 'Could not write the files: check them on the computer.' } : { ...list, applied: true };
}

/**
 * Without `token`: the files the rename would change. With the token of that list: the same rename made, as
 * the desktop's editor makes one in files it has not open, only inside projects' folders.
 */
async function rename(deps: DeviceCodeDeps, root: string, relativePath: string, at: CodeRenameAt): Promise<CodeRenameAnswer> {
  const plan = await planned(deps, root, relativePath, at);
  if ('error' in plan) return { ok: false, error: plan.error };
  if (!plan.list.ok || !at.token) return plan.list;
  if (at.token !== plan.list.token) return { ok: false, error: 'The files changed meanwhile: start the rename again.' };
  return apply(deps, plan.edits, plan.list);
}

export function createDeviceCode(deps: DeviceCodeDeps) {
  return {
    symbolAt: (root: string, relativePath: string, at: CodeSymbolAt) => symbolAt(deps, root, relativePath, at),
    rename: (root: string, relativePath: string, at: CodeRenameAt) => rename(deps, root, relativePath, at),
  };
}
