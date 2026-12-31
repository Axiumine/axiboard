// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The command catalog's refresh of the CLIs' docs while the app runs: the
// snapshot packed with the app (harnesses/commands/command-catalog.generated.json) is as
// old as the release, and the CLIs change more often than that.
//
// At most once a day per CLI, and only when someone opens its catalog, the
// pages of harnesses/commands/<cli>.js are fetched again, in the background:
// a page kept at a release's tag (Codex's source) at the tag of the version
// installed, when it is known. A source that only the build script can make
// (the CLI's own output) keeps the entries it gave.
// The docs' servers send a Last-Modified that is the time of the request, so
// a change is told by the pages' hashes, not by a conditional request. New
// pages go through the same parser and sanity check as the snapshot, and
// must give at least 80% of the entries the snapshot has; then they are kept
// in <cacheDir>/<cli>.json and `emit('command-catalog-updated', { cli })`
// tells the window and the phones. Anything else (offline, a proxy refusing,
// a page that changed its layout) keeps what the catalog already has.
//
// A copy written by another version of the parser is not used: the snapshot
// of that app is then the better one.

import fs from 'fs';
import path from 'path';
import * as commands from './harnesses/commands';
import type { CatalogEntry } from './command-catalog';

/** A part of the catalog for one CLI, as the parser builds it and the cache keeps it. */
export interface DocsPart {
  generatedAt?: string;
  refreshedAt?: string;
  cliVersion?: string;
  parser?: string;
  sources?: unknown;
  entries: CatalogEntry[];
  [key: string]: unknown;
}

interface DocsSource {
  id: string;
  url?: string;
  buildOnly?: boolean;
}
interface CliModule {
  SOURCES: DocsSource[];
}

/** What the refresher needs of harnesses/commands (the real module, or a fake in tests). */
export interface DocsCatalog {
  parserHash(cli: string): string;
  commandsOf(cli: string): CliModule | null | undefined;
  sourceUrl(cli: string, source: DocsSource, version: string | undefined): string | null | undefined;
  samePages(part: DocsPart | null | undefined, cli: string, pages: Record<string, string>): boolean;
  buildCli(cli: string, pages: Record<string, string>, opts?: { now?: Date; version?: string; previous?: DocsPart }): DocsPart;
}

type FetchImpl = (url: string, init: { signal: AbortSignal; redirect: 'follow' }) => Promise<{ ok: boolean; status: number; text(): Promise<string> }>;

export interface DocsRefresherOptions {
  cacheDir?: string;
  fetchImpl?: FetchImpl;
  packed?: (cli: string) => DocsPart | null | undefined;
  versionOf?: (cli: string) => string | null | undefined;
  emit?: (channel: string, payload: { cli: string }) => void;
  now?: () => number;
  ttlMs?: number;
  timeoutMs?: number;
  catalog?: DocsCatalog;
}

interface Saved {
  checkedAt: number;
  part: DocsPart | null;
}
export type RefreshResult = 'fresh' | 'unchanged' | 'updated' | 'failed' | 'skipped';

const DAY_MS = 24 * 60 * 60 * 1000;
const MIN_SHARE = 0.8;

/** The cache's folder; without one, what reads or writes it fails and the parts are only in memory. */
function givenFolder(folder: string | undefined): string {
  if (folder === undefined) throw new Error('no cache folder');
  return folder;
}

/** What was kept of each CLI, in memory and in <cacheDir>/<cli>.json. */
function savedParts(cacheDir: string | undefined) {
  const state = new Map<string, Saved>(); // cli → { checkedAt, part }
  const file = (cli: string) => path.join(givenFolder(cacheDir), `${cli}.json`);

  function load(cli: string): Saved {
    const known = state.get(cli);
    if (known) return known;
    let saved: Partial<Saved> | null = null;
    try {
      saved = JSON.parse(fs.readFileSync(file(cli), 'utf8')) as Partial<Saved> | null;
    } catch {
      // Nothing kept yet, or a file that cannot be read: as if the docs had never been looked at.
    }
    const value: Saved = { checkedAt: (saved && saved.checkedAt) || 0, part: (saved && saved.part) || null };
    state.set(cli, value);
    return value;
  }

  function save(cli: string, value: Saved): void {
    state.set(cli, value);
    try {
      fs.mkdirSync(givenFolder(cacheDir), { recursive: true });
      const tmp = `${file(cli)}.tmp`;
      fs.writeFileSync(tmp, JSON.stringify(value));
      fs.renameSync(tmp, file(cli));
    } catch {
      // What was looked at stays in memory, and the next run of the app looks again.
    }
  }

  return { load, save };
}

/** What a refresh works with. */
type Refresher = Required<Omit<DocsRefresherOptions, 'cacheDir' | 'ttlMs'>> & { store: ReturnType<typeof savedParts> };

/** A newer part than the packed one for a CLI, read by this parser; null otherwise. */
function currentPart({ store, catalog, packed }: Refresher, cli: string): DocsPart | null {
  const { part } = store.load(cli);
  if (!part || part.parser !== catalog.parserHash(cli)) return null;
  const base = packed(cli);
  if (base && base.generatedAt && part.generatedAt && part.generatedAt <= base.generatedAt) return null;
  return part;
}

async function fetchText({ fetchImpl, timeoutMs }: Refresher, url: string | null | undefined): Promise<string> {
  if (!url) throw new Error('no version for this source');
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetchImpl(url, { signal: controller.signal, redirect: 'follow' });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return await res.text();
  } finally {
    clearTimeout(timer);
  }
}

/** The pages of a CLI's sources that are fetched, by the source's id. */
async function fetchPages(refresher: Refresher, cli: string, mod: CliModule, version: string | undefined): Promise<Record<string, string>> {
  const pages: Record<string, string> = {};
  for (const source of mod.SOURCES) {
    if (source.buildOnly || !source.url) continue;
    pages[source.id] = await fetchText(refresher, refresher.catalog.sourceUrl(cli, source, version));
  }
  return pages;
}

/** The part the pages give; null when they do not parse, or give too little of what the base has. */
function partFrom({ catalog, now }: Refresher, cli: string, pages: Record<string, string>, { version, base }: { version: string | undefined; base: DocsPart | null | undefined }): DocsPart | null {
  let part: DocsPart;
  try {
    part = catalog.buildCli(cli, pages, { now: new Date(now()), ...(version ? { version } : {}), ...(base ? { previous: base } : {}) });
  } catch {
    return null;
  }
  const before = base && Array.isArray(base.entries) ? base.entries.length : 0;
  if (before && part.entries.length < before * MIN_SHARE) return null;
  return part;
}

async function refresh(refresher: Refresher, cli: string, mod: CliModule): Promise<RefreshResult> {
  const { store, catalog, packed, versionOf, emit, now } = refresher;
  const known = store.load(cli);
  const lookedAt = () => store.save(cli, { ...known, checkedAt: now() });
  const base = currentPart(refresher, cli) || packed(cli);
  const version = versionOf(cli) || (base && base.cliVersion) || undefined;
  let pages: Record<string, string>;
  try {
    pages = await fetchPages(refresher, cli, mod, version);
  } catch {
    // Offline or refused: try again tomorrow, not at every opening.
    lookedAt();
    return 'failed';
  }
  if (base && catalog.samePages(base, cli, pages)) {
    lookedAt();
    return 'unchanged';
  }
  const part = partFrom(refresher, cli, pages, { version, base });
  if (!part) {
    lookedAt();
    return 'failed';
  }
  part.refreshedAt = new Date(now()).toISOString();
  store.save(cli, { checkedAt: now(), part });
  emit('command-catalog-updated', { cli });
  return 'updated';
}

export function createDocsRefresher({ cacheDir, fetchImpl = (url, init) => fetch(url, init), packed = () => null, versionOf = () => null, emit = () => {}, now = Date.now, ttlMs = DAY_MS, timeoutMs = 10000, catalog = commands }: DocsRefresherOptions = {}) {
  const store = savedParts(cacheDir);
  const refresher: Refresher = { store, fetchImpl, packed, versionOf, emit, now, timeoutMs, catalog };
  const running = new Map<string, Promise<RefreshResult>>(); // cli → Promise

  const current = (cli: string): DocsPart | null => currentPart(refresher, cli);

  /**
   * Fetch a CLI's docs again if the last look is older than a day: resolves
   * 'fresh' (looked lately), 'unchanged', 'updated', 'failed' or 'skipped'.
   * One refresh per CLI at a time.
   */
  function maybeRefresh(cli: string): Promise<RefreshResult> {
    const mod = catalog.commandsOf(cli);
    if (!mod) return Promise.resolve('skipped');
    const active = running.get(cli);
    if (active) return active;
    if (now() - store.load(cli).checkedAt < ttlMs) return Promise.resolve('fresh');
    const job = refresh(refresher, cli, mod)
      .catch((): RefreshResult => 'failed')
      .finally(() => running.delete(cli));
    running.set(cli, job);
    return job;
  }

  return { current, maybeRefresh };
}
