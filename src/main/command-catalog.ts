// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The command catalog of a session: what its CLI understands, for the
// terminal's Commands palette and the phone's sheet.
//
// The CLI's built-in commands come from the snapshot packed with the app
// (harnesses/commands/command-catalog.generated.json, inside the main bundle), or from a
// newer copy of the docs when the refresh found one. The user's own skills,
// commands and MCP servers are read from disk for the session's folder
// (claude-local-commands.js), kept ten seconds. The version of the CLI in the
// session says which commands it may be too old for. The entries' shape is
// in shared/command-catalog-model.d.ts.
//
// Everything is read when asked, from memory and small files: opening the
// palette starts no process.

import type { OtherCli } from '../../shared/src/other-cli';
import { catalogClis } from './harnesses/commands';
import { messageOf } from '../common/unknown-values';

/** One line of the catalog (the shape is in shared/command-catalog-model.d.ts). */
export interface CatalogEntry {
  id?: string;
  kind?: string;
  name?: string;
  command?: string;
  source?: string;
  outputBehavior?: string;
  [key: string]: unknown;
}

/** The part of the snapshot (or of a refresh) that belongs to one CLI. */
export interface CatalogPart {
  generatedAt?: string;
  refreshedAt?: string;
  entries: CatalogEntry[];
  [key: string]: unknown;
}

interface Snapshot {
  clis?: Record<string, CatalogPart | undefined>;
}

/** What the session says about itself; the fields the catalog reads. */
export interface SessionContext {
  runtime?: string;
  isPlainTerminal?: boolean;
  otherCli?: OtherCli;
  transcript?: unknown;
  projectPath?: string | null;
  addDirs?: string[];
  /** Claude only: the CLAUDE_CONFIG_DIR of its account, null when unset; left out when there is none to tell. */
  configDir?: string | null;
}

type LocalScanner = (opts: { cwd: string; addDirs: string[]; configDir?: string | null }) => CatalogEntry[] | null | undefined;
type VersionsFor = (opts: { cli: string; transcript?: unknown }) => unknown;

export interface CommandCatalogOptions {
  loadSnapshot?: () => Snapshot;
  refreshed?: (cli: string) => CatalogPart | null;
  versionsFor?: VersionsFor;
  localScanners?: Record<string, LocalScanner | undefined>;
  now?: () => number;
}

interface LocalEntries {
  entries: CatalogEntry[];
  note?: string;
}

/** An entry without the file it was read from: the catalog goes to phones too, which have no use for a path of this computer. */
function withoutFile(entry: CatalogEntry): CatalogEntry {
  const sent = { ...entry };
  delete sent.file;
  return sent;
}

const LOCAL_TTL_MS = 10 * 1000;

/**
 * Built-in entries with the user's own in front: a skill or command named
 * like a built-in command runs instead of it (but not instead of its
 * aliases), so both say so.
 */
export function mergeEntries(builtIn: CatalogEntry[], local: CatalogEntry[]): CatalogEntry[] {
  if (!local.length) return builtIn;
  const mine = new Map(local.filter((e) => e.kind === 'skill' || e.kind === 'custom').map((e): [string | undefined, CatalogEntry] => [e.name, e]));
  const replaced = new Set<string | undefined>();
  const builtins = builtIn.map((e) => {
    const own = e.kind === 'slash' ? mine.get(e.name) : undefined;
    if (!own) return e;
    replaced.add(own.id);
    return { ...e, outputBehavior: `Here ${e.command} runs ${own.source === 'plugin' ? 'a plugin' : 'your'} skill of the same name; its aliases still run this one.` };
  });
  const locals = local.map((e) => (replaced.has(e.id) ? { ...e, outputBehavior: `Runs instead of the built-in ${e.command}.` } : e));
  return [...builtins.filter((e) => e.kind === 'slash'), ...locals, ...builtins.filter((e) => e.kind !== 'slash')];
}

/**
 * The entries with an id each of their own. Two names can give one id
 * (`git:commit` and `git-commit`), and the list and the use of each go by it.
 */
function withOwnIds(entries: CatalogEntry[]): CatalogEntry[] {
  const taken = new Set<string>();
  return entries.map((entry) => {
    if (entry.id === undefined) return entry;
    let id = entry.id;
    let n = 1;
    // No scanner writes a `~` in an id.
    while (taken.has(id)) id = `${entry.id}~${++n}`;
    taken.add(id);
    return { ...entry, id };
  });
}

/** What a CLI's scanner reads for a session in `cwd`; a note says why when it cannot. */
function scanned(scan: LocalScanner, cwd: string, ctx: SessionContext): LocalEntries {
  try {
    return { entries: withOwnIds(scan({ cwd, addDirs: ctx.addDirs || [], ...(ctx.configDir !== undefined ? { configDir: ctx.configDir } : {}) }) || []) };
  } catch (err) {
    return { entries: [], note: `Your own commands could not be read: ${messageOf(err)}` };
  }
}

/** The user's own entries of a CLI for a session's folder, as its scanner reads them, kept a few seconds. */
function localReader(localScanners: Record<string, LocalScanner | undefined>, now: () => number): (cli: string, ctx: SessionContext) => LocalEntries {
  const localCache = new Map<string, { at: number; value: LocalEntries }>();
  return (cli, ctx) => {
    const scan = localScanners[cli];
    if (!scan || !ctx.projectPath) return { entries: [] };
    const key = JSON.stringify([cli, ctx.projectPath, ctx.addDirs || [], ctx.configDir === undefined, ctx.configDir]);
    const hit = localCache.get(key);
    if (hit && now() - hit.at < LOCAL_TTL_MS) return hit.value;
    const value = scanned(scan, ctx.projectPath, ctx);
    localCache.set(key, { at: now(), value });
    // Keep the cache small: one entry per folder seen lately.
    if (localCache.size > 50) for (const oldest of [...localCache.keys()].slice(0, 1)) localCache.delete(oldest);
    return value;
  };
}

/** The part of the packed snapshot that is a CLI's; the snapshot is read once. */
function packedReader(loadSnapshot: () => Snapshot): (cli: string) => CatalogPart | null {
  let snapshot: Snapshot | null = null;
  return (cli) => {
    if (!snapshot) {
      try {
        snapshot = loadSnapshot();
      } catch {
        snapshot = { clis: {} };
      }
    }
    return (snapshot.clis || {})[cli] || null;
  };
}

/** Where a catalog's entries come from. */
interface CatalogSources {
  refreshed: (cli: string) => CatalogPart | null;
  packed: (cli: string) => CatalogPart | null;
  localEntries: (cli: string, ctx: SessionContext) => LocalEntries;
}

/** Which docs the built-in entries are from: the newer copy's, else the packed one's. */
function docsOf(part: CatalogPart | null, newer: CatalogPart | null) {
  return {
    generatedAt: part ? part.generatedAt : undefined,
    refreshedAt: newer ? newer.refreshedAt : undefined,
    origin: newer ? 'refreshed' : 'bundled',
  };
}

function buildCatalog(sources: CatalogSources, { cli, target, version }: { cli: string; target: string; version: unknown }, ctx: SessionContext) {
  if (!catalogClis().includes(cli)) return null;
  const newer = sources.refreshed(cli);
  const part = newer || sources.packed(cli);
  const notes: string[] = [];
  if (!part) notes.push('The list of built-in commands could not be read.');
  const local = target === 'agent' ? sources.localEntries(cli, ctx) : { entries: [] };
  if (local.note) notes.push(local.note);
  return {
    cli,
    target,
    version,
    docs: docsOf(part, newer),
    entries: mergeEntries(part ? part.entries : [], local.entries.map(withoutFile)),
    notes: notes.length ? notes : undefined,
  };
}

/**
 * `loadSnapshot()` gives the packed snapshot (read once), `refreshed(cli)` a
 * newer part for a CLI or null, `versionsFor(ctx)` the CLI versions of a
 * session (session-version.js), `localScanners[cli](ctx)` the user's own
 * entries for a session's folder.
 */
// eslint-disable-next-line @typescript-eslint/no-require-imports -- lazy: a large file, read when the first catalog is asked and not at the app's start
export function createCommandCatalog({ loadSnapshot = () => require('./harnesses/commands/command-catalog.generated.json') as Snapshot, refreshed = () => null, versionsFor = () => ({ source: 'unknown' }), localScanners = {}, now = Date.now }: CommandCatalogOptions = {}) {
  const sources: CatalogSources = { refreshed, packed: packedReader(loadSnapshot), localEntries: localReader(localScanners, now) };

  /** The CLIs that have a catalog. */
  function clis(): string[] {
    return catalogClis();
  }

  /**
   * The catalog of a session: `ctx` is { runtime, isPlainTerminal,
   * transcript, projectPath, addDirs }. A plain terminal gets the catalog of
   * `cli` (Claude when not given), aimed at a shell; a CLI without a catalog
   * gives null, and so does one the user added.
   */
  function forSession(ctx: SessionContext = {}, { cli }: { cli?: string | undefined } = {}) {
    if (ctx.otherCli) return null;
    if (ctx.isPlainTerminal) {
      const chosen = cli || 'claude';
      return buildCatalog(sources, { cli: chosen, target: 'terminal', version: versionsFor({ cli: chosen }) }, ctx);
    }
    const runtime = ctx.runtime || 'claude';
    return buildCatalog(sources, { cli: runtime, target: 'agent', version: versionsFor({ cli: runtime, transcript: ctx.transcript }) }, ctx);
  }

  /** The skills and commands of the user's own in a session's catalog, each with its file where it has one. */
  function ownEntries(ctx: SessionContext): CatalogEntry[] {
    if (ctx.isPlainTerminal) return [];
    return sources.localEntries(ctx.runtime || 'claude', ctx).entries.filter((e) => e.kind === 'skill' || e.kind === 'custom');
  }

  return { clis, forSession, ownEntries, packed: sources.packed };
}
