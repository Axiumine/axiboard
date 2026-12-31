// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The command catalog's built-in commands, one module per CLI (claude.ts…).
//
// Each module exports:
//
//   id          the CLI, as in harnesses/index.js
//   SOURCES     [{ id, url }]: the pages it reads. A url with `{tag}` is read
//               at the git tag of a CLI version (tagFor(version)); a source
//               with `run` (and `buildOnly`) is the output of a command of
//               the CLI, run by the build script only: the refresh while the
//               app runs keeps the entries it gave
//   parseDocs(pages, { previous })   { [source id]: text } → catalog entries
//   sanity(entries)    → messages, empty when the entries look right
//   tagFor(version)    optional, for `{tag}` urls
//
// The snapshot packed with the app (command-catalog.generated.json, beside this file) is
// written by scripts/build-command-catalog.mjs with buildCli(); the refresh at
// run time uses the same functions, so both read the docs alike.

import crypto from 'node:crypto';
import * as claude from './claude';
import * as codex from './codex';
import * as opencode from './opencode';
import PARSER_HASHES from './parser-hash.generated.json';
import type { CliModule, CliPart, CommandEntry, KeptPart, Pages, SnapshotSource, SourceSpec } from './types';
import { fieldOf, fieldsIn, isList, isObject } from '../../../common/unknown-values';
import { present } from '../../../common/present';
import { byCodeUnit } from '../../knowledge-text';

export type { CliModule, CliPart, Pages, SourceSpec } from './types';

/** The packed snapshot: each CLI's part. */
export interface Snapshot {
  schema: number;
  clis: Record<string, CliPart>;
}

/** A snapshot read from disk, which validateSnapshot checks; anything may be missing. */
interface SnapshotLike {
  schema?: number;
  clis?: Record<string, { entries?: unknown } | null | undefined>;
}

// A list of whole modules, which Knip reads as a use of everything each one exports.
const CLIS: CliModule[] = [claude, codex, opencode];
const MODULES: Record<string, CliModule> = Object.fromEntries(CLIS.map((mod) => [mod.id, mod]));
const HASHES: Record<string, string> = PARSER_HASHES;

export const SCHEMA = 1;
const KINDS = new Set(['slash', 'cli', 'flag', 'skill', 'custom', 'mcp', 'shortcut']);
const SOURCES = new Set(['official-docs', 'cli-source', 'cli-completion', 'project', 'user', 'plugin', 'config']);

/** The module of a CLI, or null. */
export function commandsOf(cli: string): CliModule | null {
  return MODULES[cli] || null;
}

/** The CLIs that have a catalog of built-in commands. */
export function catalogClis(): string[] {
  return Object.keys(MODULES);
}

export const sha256 = (text: unknown): string => crypto.createHash('sha256').update(String(text)).digest('hex');

/**
 * A hash of the code that reads a CLI's docs (markdown and its module), line
 * endings aside. The snapshot records it, so a change to the parser is a
 * reason to build the snapshot again even when the docs did not change.
 * The hashes are in parser-hash.generated.json, written by
 * scripts/gen-parser-hash.mjs (a test says when they are stale); being a JSON
 * file they are inside the bundle too.
 */
export function parserHash(cli: string): string {
  return present(HASHES[cli], `hash of the ${cli} parser`);
}

/** A source's url for a CLI version (`{tag}` filled in); null when it needs a version not given. */
export function sourceUrl(cli: string, source: SourceSpec, version?: string): string | null {
  if (!source.url) return null;
  if (!source.url.includes('{tag}')) return source.url;
  const mod = commandsOf(cli);
  return version && mod && mod.tagFor ? source.url.replace('{tag}', mod.tagFor(version)) : null;
}

/** What a CLI's part is built with besides its pages. */
interface Built {
  meta: Record<string, { lastModified?: string }>;
  version: string | undefined;
  previous: KeptPart | undefined;
}

/** What the part records of a source: its url or command and the hash of its page, or what was kept of a build-only one whose page is not given. */
function sourceRecord(cli: string, source: SourceSpec, pages: Pages, { meta, version, previous }: Built): SnapshotSource {
  if (typeof pages[source.id] !== 'string') {
    const kept = source.buildOnly && previous && previous.sources && previous.sources[source.id];
    if (!kept) throw new Error(`${cli}: page ${source.id} is missing`);
    return kept;
  }
  const url = sourceUrl(cli, source, version);
  const built: SnapshotSource = { ...(url ? { url } : { run: (source.run || []).join(' ') }), sha256: sha256(pages[source.id]) };
  const said = meta[source.id];
  if (said && said.lastModified) built.lastModified = said.lastModified;
  return built;
}

/**
 * One CLI's part of the snapshot from its pages: { generatedAt, parser,
 * cliVersion?, sources, entries }. `meta` gives each source's Last-Modified,
 * when the server sent one; `version` the CLI version the pages are of;
 * `previous` the part to keep a build-only source's entries from when its
 * page is not given. Throws when the pages do not pass the sanity check.
 */
export function buildCli(cli: string, pages: Pages, { now = new Date(), meta = {}, version, previous }: { now?: Date; meta?: Record<string, { lastModified?: string }>; version?: string; previous?: KeptPart } = {}): CliPart {
  const mod = commandsOf(cli);
  if (!mod) throw new Error(`No command catalog for ${cli}`);
  const sources: Record<string, SnapshotSource> = {};
  for (const source of mod.SOURCES) sources[source.id] = sourceRecord(cli, source, pages, { meta, version, previous });
  const entries = mod.parseDocs(pages, { previous });
  const problems = mod.sanity(entries);
  if (problems.length) throw new Error(`${cli}: the docs do not read as expected:\n  ${problems.join('\n  ')}`);
  const cliVersion = version || (previous && previous.cliVersion);
  return { generatedAt: now.toISOString(), parser: parserHash(cli), ...(cliVersion ? { cliVersion } : {}), sources, entries };
}

/**
 * Is a CLI's part built from the same pages as `pages` (same hashes), by the
 * same parser? Only the pages given are compared (a build-only one may not be).
 */
export function samePages(part: KeptPart | null | undefined, cli: string, pages: Pages): boolean {
  const mod = commandsOf(cli);
  if (!part || !part.sources || !mod || part.parser !== parserHash(cli)) return false;
  const { sources } = part;
  const given = mod.SOURCES.filter((s) => typeof pages[s.id] === 'string');
  return given.length > 0 && given.every((s) => sources[s.id]?.sha256 === sha256(pages[s.id]));
}

const isEntry = (value: unknown): value is CommandEntry => isObject(value);

/** What is wrong with the id of an entry, or else with its CLI; null when both are right. */
function idFault(cli: string, entry: unknown, where: string): string | null {
  const e = fieldsIn(entry);
  if (!entry || typeof e.id !== 'string' || !e.id.startsWith(`${cli}:`)) return `${where}: bad id`;
  return e.cli === cli ? null : `${where}: cli is ${String(e.cli)}`;
}

/** What is wrong with one entry of a CLI's part, as messages. */
function entryProblemsOf(cli: string, entry: unknown): string[] {
  const where = `${cli}: ${String(entry && fieldsIn(entry).id)}`;
  const fault = idFault(cli, entry, where);
  const problems = fault === null ? [] : [fault];
  // Read with fieldOf: an entry that is nothing at all fails here.
  const kind = fieldOf(entry, 'kind');
  const source = fieldOf(entry, 'source');
  if (!KINDS.has(String(kind))) problems.push(`${where}: kind ${String(kind)}`);
  if (!SOURCES.has(String(source))) problems.push(`${where}: source ${String(source)}`);
  for (const key of ['command', 'name', 'description']) {
    const text = fieldOf(entry, key);
    if (typeof text !== 'string' || !text) problems.push(`${where}: no ${key}`);
  }
  return problems;
}

/** What is wrong with one CLI's part of a snapshot. */
function partProblems(cli: string, part: { entries?: unknown } | null | undefined): string[] {
  const mod = commandsOf(cli);
  if (!mod) return [`${cli}: unknown CLI`];
  if (!part || !isList(part.entries)) return [`${cli}: no entries`];
  const problems: string[] = [];
  for (const entry of part.entries) problems.push(...entryProblemsOf(cli, entry));
  problems.push(...mod.sanity(part.entries.filter(isEntry)).map((p) => `${cli}: ${p}`));
  return problems;
}

/** What is wrong with a snapshot, as messages; empty when it can be used. */
export function validateSnapshot(snapshot: SnapshotLike | null | undefined): string[] {
  if (!snapshot || snapshot.schema !== SCHEMA) return [`schema is not ${SCHEMA}`];
  return Object.entries(snapshot.clis || {}).flatMap(([cli, part]) => partProblems(cli, part));
}

/** The snapshot as JSON with one entry per line, so a change in the docs is a readable diff. */
export function serializeSnapshot(snapshot: Snapshot): string {
  const lines: string[] = ['{', `  "schema": ${JSON.stringify(snapshot.schema)},`, '  "clis": {'];
  const clis = Object.keys(snapshot.clis).sort(byCodeUnit);
  clis.forEach((cli, i) => {
    const part = present(snapshot.clis[cli], `part of ${cli}`);
    lines.push(`    ${JSON.stringify(cli)}: {`);
    lines.push(`      "generatedAt": ${JSON.stringify(part.generatedAt)},`);
    lines.push(`      "parser": ${JSON.stringify(part.parser)},`);
    if (part.cliVersion) lines.push(`      "cliVersion": ${JSON.stringify(part.cliVersion)},`);
    lines.push(`      "sources": ${JSON.stringify(part.sources)},`);
    lines.push('      "entries": [');
    part.entries.forEach((e, j) => lines.push(`        ${JSON.stringify(e)}${j < part.entries.length - 1 ? ',' : ''}`));
    lines.push('      ]');
    lines.push(`    }${i < clis.length - 1 ? ',' : ''}`);
  });
  lines.push('  }', '}', '');
  return lines.join('\n');
}
