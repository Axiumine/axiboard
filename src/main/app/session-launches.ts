// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What a new session was started with: the options of the open-terminal start that spawned it (recordLaunchLink in
// open-terminal-launch.ts), kept by session id for as long as the session has no transcript. A session whose CLI ended
// before it wrote one is started again as a new session (open-terminal.ts, shouldStartFresh), with these options when
// the start gives none, and a window that never started it (a session window it was popped out to, a project window,
// the main window after a reload) asks for its launch here (get-session-launch, ipc/sessions.ts), so that it starts
// again with its first prompt, its fork source and its worktree, not only with what the storage of the launches keeps
// (views/split/session-split.ts leaves the options of one launch out). They are kept in the database as well
// (session-launch-store.ts), so that they survive a restart of the app, and they are let go as soon as they are not
// asked for any more: the session has a transcript, the user dismissed its row (forget-session-launch), its id changed
// (ipc/session-launches.ts), its process ended for good (wire-session-pty.ts), or the app started again with no process
// of it left (settle). It keeps the newest SESSION_LAUNCHES_MAX; past that, the oldest go. Each launch knows the engine
// its process ran in (herdr-core or inside the app), because that says whether the process can still be running when
// the app starts again.

import { startedOptions } from '../../common/started-launch';
import type { LaunchEngine, LaunchStore } from './session-launch-store';

type Options = Record<string, unknown>;

/** A kept launch: the options, and the engine of the process (null: not known, a launch kept by an older app). */
interface Kept {
  options: Options | null;
  engine: LaunchEngine | null;
}

/** What it takes to start a session again from a paired device: its folder, and the options it started with. */
export interface LaunchAgain {
  projectPath: string;
  options: Options | null;
}

/** What a window is given: the options of the start that spawned the session (null when it was given none). */
export interface SessionLaunch {
  options: Options | null;
}

/** How many launches stay: the newest, as the storage of the launches in the renderer does. */
export const SESSION_LAUNCHES_MAX = 200;

/** The engine a PTY runs in: only herdr-core's PTY can be relabelled, and only herdr-core outlives the app. */
export function launchEngineOf(pty: { relabel?: unknown }): LaunchEngine {
  return pty.relabel ? 'hc' : 'inside';
}

/** The engine a launch is kept with when its session is started in `started`: a launch of herdr-core stays one, as its process there may still run. */
function engineKept(before: Kept | undefined, started: LaunchEngine | null): LaunchEngine | null {
  return before?.engine === 'hc' ? 'hc' : started;
}

class SessionLaunches {
  readonly #kept = new Map<string, Kept>();
  /** Where each one started, for a paired device, which has no row of it: in memory alone, as no such session is left after a restart of the app. */
  readonly #folders = new Map<string, string>();
  #store: LaunchStore | null = null;

  /** A launch is no longer asked for: it goes, here and in the database. */
  #drop(sessionId: string): void {
    this.#folders.delete(sessionId);
    if (this.#kept.delete(sessionId)) this.#store?.remove(sessionId);
  }

  /** The launches of the sessions that have a transcript by now (`cached` finds their rows) are no longer asked for; `except` is the one just kept. */
  #settle(cached: (sessionId: string) => unknown, except?: string): void {
    for (const id of [...this.#kept.keys()]) if (id !== except && cached(id)) this.#drop(id);
  }

  /** Past the cap, the oldest go. */
  #trim(): void {
    for (const oldest of [...this.#kept.keys()]) {
      if (this.#kept.size <= SESSION_LAUNCHES_MAX) break;
      this.#drop(oldest);
    }
  }

  /**
   * A session was spawned as a new one with `options`, as the window asked for it. The `launch` of a session that
   * another one started is not kept, nor its `origin`: only main may set them, and they are already recorded.
   * A start that gives no options leaves a launch kept before as it is: a window that brings the session back to
   * itself starts it with none, and that is not a new choice. Nor is the engine one that goes from herdr-core to
   * inside the app: a session of herdr-core that its window starts again inside the app may still run in herdr-core
   * (it could not be reached), so its launch stays the one of herdr-core, whose process outlives the app. Any other
   * change of engine is the new process's. `cached` says which sessions have a transcript.
   */
  remember(sessionId: string, options: Options | null | undefined, cached: (sessionId: string) => unknown = () => null, started: LaunchEngine | null = null): void {
    const rest = { ...options };
    delete rest.launch;
    delete rest.origin;
    delete rest.renewTrust;
    const given = Object.keys(rest).length > 0;
    const before = this.#kept.get(sessionId);
    const engine = engineKept(before, started);
    if (!given && before && before.engine === engine) return;
    // Set again, it is the newest.
    const kept = { options: given ? rest : (before?.options ?? null), engine };
    this.#kept.delete(sessionId);
    this.#kept.set(sessionId, kept);
    this.#store?.save(sessionId, kept.options, engine);
    this.#settle(cached, sessionId);
    this.#trim();
  }

  /**
   * The launch of a session, or null: none was kept (it was never started by the app) or the session has a
   * transcript by now (`cached` finds its row in the cache of the transcripts), which is where a resume goes from, and
   * then the launch is let go. A session that changed its id (codex's real one, a fork) wrote its transcript to do so,
   * and the launch kept under its first id is not asked for again.
   */
  of(sessionId: unknown, cached: (sessionId: string) => unknown): SessionLaunch | null {
    if (typeof sessionId !== 'string' || !this.#kept.has(sessionId)) return null;
    if (cached(sessionId)) {
      this.#drop(sessionId);
      return null;
    }
    return { options: this.#kept.get(sessionId)?.options ?? null };
  }

  /** The folder a session kept here was started in. */
  startedIn(sessionId: string, projectPath: string): void {
    if (this.#kept.has(sessionId)) this.#folders.set(sessionId, projectPath);
  }

  /** What a paired device starts a session again with, whole; null when `of` has none, or its folder is not known. */
  again(sessionId: unknown, cached: (sessionId: string) => unknown): LaunchAgain | null {
    const launch = this.of(sessionId, cached);
    const projectPath = this.#folders.get(String(sessionId));
    return launch && projectPath !== undefined ? { projectPath, options: startedOptions(launch.options) } : null;
  }

  /**
   * The options a session is started again with, that never wrote a transcript and that open-terminal starts as a new
   * session in place of a resume: those its window gave, or, when it gave none (a window brings the session back to
   * itself once its CLI is gone), the launch kept, as a window would start it again (startedOptions: its plan item and
   * its schedule were recorded by its first start).
   */
  startWith<T extends Options>(sessionId: string, options: T | null | undefined): T | null | undefined;
  startWith(sessionId: string, options: Options | null | undefined): Options | null | undefined {
    if (Object.keys(options ?? {}).length) return options;
    return startedOptions(this.#kept.get(sessionId)?.options) ?? options;
  }

  /** The user removed the row of the session: its launch is not asked for again. */
  forget(sessionId: unknown): void {
    if (typeof sessionId === 'string') this.#drop(sessionId);
  }

  /**
   * The app is quitting and the process of a session ended with it, which ran in `engine`: its launch goes, as no
   * row starts it again. Not so for the launch of a session of herdr-core when the process that ended ran inside the
   * app: a window started it again there while herdr-core could not be reached, and its process in herdr-core may
   * still run. That launch stays, and goes as `settle` says.
   */
  endedWithApp(sessionId: string, engine: LaunchEngine): void {
    if (engine === 'inside' && this.#kept.get(sessionId)?.engine === 'hc') return;
    this.#drop(sessionId);
  }

  /**
   * As the app starts, once the sessions herdr-core kept are picked up (`open` has them): the launch of a session that
   * is not running and has no transcript is let go when its process is surely gone, and no row can start it again: the
   * app that ran it was closed, or it was removed, or its id changed. That is surely so for a session that ran inside
   * the app (it ended with it), and for one of herdr-core that a running herdr-core does not list (`kept` has the ids
   * it lists). `kept` is null when herdr-core cannot be asked (it is off, not installed, did not start, or its list
   * could not be read): its sessions may be running and be picked up at a later start, so their launches stay, and so
   * do those of an unknown engine (a launch kept by an older app).
   */
  settle(open: ReadonlyMap<string, { realSessionId?: string | null }>, kept: readonly string[] | null, cached: (sessionId: string) => unknown): void {
    const running = new Set(kept);
    for (const [id, session] of open) running.add(id).add(session.realSessionId ?? id);
    for (const [id, launch] of [...this.#kept]) {
      if (cached(id) || (!running.has(id) && (kept || launch.engine === 'inside'))) this.#drop(id);
    }
  }

  /**
   * Keep the launches in `store` from now on, and bring back those it holds, as the app was closed with them (the ones
   * of sessions that have a transcript now go at once). Called once, as the app starts.
   */
  keepIn(store: LaunchStore, cached: (sessionId: string) => unknown): void {
    this.#store = store;
    for (const [id, options, engine] of store.load()) this.#kept.set(id, { options, engine });
    this.#settle(cached);
    this.#trim();
  }
}

export type { SessionLaunches };

/** Launches of their own, for a test. */
export function createSessionLaunches(): SessionLaunches {
  return new SessionLaunches();
}

/** The launches of the app. */
export const sessionLaunches = createSessionLaunches();
