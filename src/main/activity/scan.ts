// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Reads the actions out of the transcripts, in the indexing worker
// (workers/index-sessions.ts). It goes a slice at a time, so that the lists of
// sessions never wait for years of history: `note` says which folders may have
// something new, `work` reads for about as long as it is told, and what is left
// waits for the next turn. Each part of a transcript is saved with the place
// where the next one starts, so nothing is read twice, whenever the app stops.
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type { Harness } from '../harnesses/types';
import { agentMetaOf } from './agent-meta';
import { scanLines } from '../jsonl-scan';
import { withoutSizes, type ActivityEvent, type LineReader, type Sink, type TranscriptOf } from './events';
import { claudeReader } from './extract-claude';
import { codexReader } from './extract-codex';
import { readOpencodeMessages } from './extract-opencode';
import { createOwnership, type OwnerOf, type OwnershipDb } from './ownership';
import { claudeAnswers, codexParent, factsOf, isOpencodeSource, OPENCODE, READ_AS, sourcesOf, stampOf, type ListedSession, type Source } from './sources';
import type { ActivityStore, FileCursor } from './store';
import { present } from '../../common/present';
import { narrowed } from '../../common/narrow';

export interface ScanDb extends OwnershipDb {
  getAllCached(): ListedSession[];
}

export interface ScanDeps {
  store: ActivityStore;
  db: ScanDb;
  getHarness(id: string | null | undefined): Harness;
  /** The pause between two parts; a test takes none. */
  rest?: (ms: number) => Promise<void>;
  now?: () => number;
  log: { error(...args: unknown[]): void };
}

/** How the reading goes: the transcripts read in this turn, and those left. */
export interface ScanProgress {
  read: number;
  left: number;
}

/** How much of a file is read, and saved, at a time. */
const PART_BYTES = 8 * 1024 * 1024;
/** What a file starts with says whether it is still the same one. */
const HEAD_BYTES = 1024;
const CODEX_FOLDER = 'codex/';

const READERS: Record<string, (sink: Sink, whose: TranscriptOf, saved?: unknown) => LineReader> = { claude: claudeReader, codex: codexReader };

const pause = (ms: number): Promise<void> =>
  new Promise((resolve) => {
    setTimeout(resolve, ms);
  });

function headOf(fd: number, { size, dev, ino }: fs.Stats): string {
  const head = Buffer.alloc(Math.min(HEAD_BYTES, size));
  fs.readSync(fd, head, 0, head.length, 0);
  return createHash('sha256').update(`${READ_AS}:${dev}:${ino}:`).update(head).digest('hex');
}

export class ActivityScan {
  readonly #deps: ScanDeps;
  readonly #rest: (ms: number) => Promise<void>;
  readonly #now: () => number;
  /** The folders to look into, null for all of them: at first, as a worker that starts again must find what the last one left. */
  #folders: Set<string> | null = null;
  #waiting: Source[] = [];
  #ownerOf: OwnerOf = () => null;
  /** The parent of each rollout of Codex that is of no listed session, as the rollout was then: it is not opened again to ask. */
  readonly #parents = new Map<string, { stamp: string; parent: string | null }>();

  constructor(deps: ScanDeps) {
    this.#deps = deps;
    this.#rest = deps.rest ?? pause;
    this.#now = deps.now ?? Date.now;
  }

  /** These folders of transcripts may have something new; all of them, when none is named. */
  note(folders?: readonly string[]): void {
    if (!folders) this.#folders = null;
    else for (const folder of folders) this.#folders?.add(folder);
  }

  /** Reads for about so long, and says how much is left. */
  async work(budgetMs: number): Promise<ScanProgress> {
    this.#look();
    const end = this.#now() + budgetMs;
    let read = 0;
    while (this.#waiting.length && this.#now() < end) {
      const source = present(this.#waiting.shift(), 'transcript to read');
      try {
        await this.#read(source);
      } catch (err) {
        // It is read again when it changes, or when the app starts.
        this.#deps.log.error('[activity] could not read a transcript', source.path, err);
      }
      read++;
    }
    return { read, left: this.#waiting.length };
  }

  // --- What there is to read ---

  #look(): void {
    const folders = this.#folders;
    if (folders?.size === 0) return;
    this.#folders = new Set();
    this.#ownerOf = createOwnership(this.#deps.db);
    const stamps = this.#deps.store.stamps();
    const rows = this.#deps.db.getAllCached().filter((row) => !folders || folders.has(row.folder));
    const all = [...rows.flatMap((row) => sourcesOf(row, this.#deps.getHarness(row.runtime))), ...this.#codexAgents(folders, stamps)];
    const found = all.filter(({ path, stamp, facts }) => stamps.get(path) !== stamp && this.#ownerOf(facts.sessionId, facts.projectPath) !== null).toSorted((a, b) => b.changedAt - a.changedAt);
    // The latest first, and before what already waits: a session that works now is seen now, whatever is left of the past.
    const paths = new Set(found.map((source) => source.path));
    this.#waiting = [...found, ...this.#waiting.filter((source) => !paths.has(source.path))];
  }

  /** The rollouts of Codex's subagents, which are in no list: those that are new, or have grown. */
  #codexAgents(folders: ReadonlySet<string> | null, stamps: ReadonlyMap<string, string>): Source[] {
    const codex = this.#deps.getHarness('codex');
    if (!codex.available()) return [];
    const listed = new Map(
      this.#deps.db
        .getAllCached()
        .filter((row) => row.runtime === 'codex')
        .map((row) => [row.sessionId, row]),
    );
    const sessionOf = new Map<string, string>();
    const names = folders ? [...folders].filter((name) => name.startsWith(CODEX_FOLDER)) : codex.listFolders();
    // By their names, which start with the date: a subagent comes after the thread it is from.
    const files = names.flatMap((name) => codex.listTranscripts(codex.folderPath(name.slice(CODEX_FOLDER.length)))).sort((a, b) => (a < b ? -1 : 1));
    return files.flatMap((file) => {
      const agent = codex.sessionIdFromPath(file);
      const stamp = stampOf(file);
      if (!agent || !stamp || listed.has(agent) || stamps.get(file) === stamp.stamp) return [];
      const row = listed.get(this.#sessionOfThread(this.#parentOf(file, stamp.stamp), listed, sessionOf) ?? '');
      if (!row) return [];
      sessionOf.set(agent, row.sessionId);
      return [{ path: file, ...stamp, agent, facts: factsOf(row) }];
    });
  }

  #parentOf(file: string, stamp: string): string | null {
    const known = this.#parents.get(file);
    if (known?.stamp === stamp) return known.parent;
    const parent = codexParent(file);
    this.#parents.set(file, { stamp, parent });
    return parent;
  }

  /** The listed session a thread is, or comes from. */
  #sessionOfThread(thread: string | null, listed: ReadonlyMap<string, unknown>, sessionOf: ReadonlyMap<string, string>): string | null {
    if (thread === null || listed.has(thread)) return thread;
    return sessionOf.get(thread) ?? this.#deps.store.sessionOfAgent(thread);
  }

  // --- Reading ---

  /**
   * Whether a session is of a project that keeps an index: asked again before each part is saved, as the user may turn it off
   * meanwhile. One in no project has nowhere to be shown, and those of a deleted project are not read again.
   */
  #isWanted({ facts }: Source): boolean {
    const owner = this.#ownerOf(facts.sessionId, facts.projectPath);
    return owner !== null && !this.#deps.store.turnedOff().get(owner)?.has('index');
  }

  async #read(source: Source): Promise<void> {
    if (!this.#isWanted(source)) return;
    if (source.path.startsWith(OPENCODE)) this.#readOpencode(source);
    else await this.#readFile(source);
  }

  #save(source: Source, cursor: FileCursor, events: ActivityEvent[]): boolean {
    if (!this.#isWanted(source)) return false;
    const owner = present(this.#ownerOf(source.facts.sessionId, source.facts.projectPath), 'project of the session');
    // What the user deleted of the project's past does not come back, whenever its transcripts are read again.
    const since = this.#deps.store.keptSince(owner);
    const kept = this.#deps.store.turnedOff().get(owner)?.has('output') ? withoutSizes(events) : events;
    const subagent = source.agent === null ? null : agentMetaOf(source.path);
    this.#deps.store.commit(
      cursor,
      source.facts,
      kept.filter(({ at }) => at >= since),
      subagent,
    );
    return true;
  }

  async #readFile(source: Source): Promise<void> {
    const fd = fs.openSync(source.path, 'r');
    try {
      const stat = fs.fstatSync(fd);
      const cursor = this.#deps.store.open(source.path, { sessionId: source.facts.sessionId, agent: source.agent, head: headOf(fd, stat), size: stat.size });
      await this.#readParts(source, cursor, { fd, size: stat.size });
    } finally {
      fs.closeSync(fd);
    }
  }

  async #readParts(source: Source, cursor: FileCursor, { fd, size }: { fd: number; size: number }): Promise<void> {
    let events: ActivityEvent[] = [];
    const makeReader = READERS[source.facts.cli] ?? claudeReader;
    const reader = makeReader(
      (event) => {
        events.push(event);
      },
      this.#whose(source),
      JSON.parse(cursor.state),
    );
    let length = PART_BYTES;
    for (let isDone = false; !isDone;) {
      const started = this.#now();
      const end = Math.min(size, cursor.offset + length);
      const { consumed } = scanLines(
        fd,
        cursor.offset,
        (line) => {
          reader.line(line);
        },
        end,
      );
      isDone = end === size;
      // A line longer than the part: with a longer one.
      if (consumed === cursor.offset && !isDone) {
        length *= 2;
        continue;
      }
      Object.assign(cursor, { offset: consumed, state: JSON.stringify(reader.state()), stamp: isDone ? source.stamp : '' });
      if (!this.#save(source, cursor, events)) return;
      events = [];
      await this.#rest((this.#now() - started) / 3);
    }
  }

  /** A session that was forked has copies of its subagents' transcripts too, under the same names. */
  #whose({ path: file, agent }: Source): TranscriptOf {
    const copyOf = agent === null ? null : this.#deps.store.pathOfAgent(agent, file);
    return {
      agent,
      ...(copyOf !== null && { copyOf }),
      answersIn: (origin) => claudeAnswers(path.isAbsolute(origin) ? origin : path.join(path.dirname(file), `${origin}.jsonl`)),
    };
  }

  #readOpencode(source: Source): void {
    const sessionId = source.path.slice(OPENCODE.length);
    const harness = narrowed(this.#deps.getHarness('opencode'), isOpencodeSource, 'OpenCode');
    const open = (size: number): FileCursor => this.#deps.store.open(source.path, { sessionId: source.facts.sessionId, agent: source.agent, head: READ_AS, size });
    let cursor = open(Infinity);
    const { messages, cursor: next, reset } = harness.readMessagesSince(sessionId, cursor.offset);
    // The session has fewer messages than were read: it is read again from the start.
    if (reset) cursor = open(-1);
    const events: ActivityEvent[] = [];
    readOpencodeMessages(
      messages,
      (event) => {
        events.push(event);
      },
      source,
    );
    this.#save(source, { ...cursor, offset: next, stamp: source.stamp }, events);
  }
}
