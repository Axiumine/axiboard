// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// lsp/session.ts — one language server session as lsp/manager.ts keeps it: the
// record, what a window is told about it, and how its process is started.

import { pathToFileURL } from 'url';
import type { ChildProcessWithoutNullStreams, SpawnOptionsWithoutStdio } from 'child_process';
import { DEFAULT_TIMEOUT } from './servers';
import type { ServerDef } from './servers';
import type { MessageReader } from './framing';

type Timer = ReturnType<typeof setTimeout>;

export type SpawnFn = (file: string, args: string[], options: SpawnOptionsWithoutStdio) => ChildProcessWithoutNullStreams;
export type LspState = 'starting' | 'ready' | 'indexing' | 'restarted' | 'error' | 'stopped';

export interface LocatedServer {
  bin: string;
  path: string;
  args: string[];
}
export interface Place {
  projectId: string;
  folder: string;
}

export interface LspSessionInfo {
  sessionId: string;
  serverId: string;
  label: string;
  languageId: string;
  rootUri: string;
  folder: string;
  projectId: string;
  state: LspState;
  message: string;
  timeout: number;
}

export interface Session {
  id: string;
  key: string;
  ownerId: number;
  server: ServerDef;
  located: LocatedServer;
  folder: string;
  projectId: string;
  rootUri: string;
  openDocs: Set<unknown>;
  progress: Map<unknown, string>;
  crashes: number[];
  lastUsed: number;
  state: LspState;
  message: string;
  stopping?: boolean;
  stopReason?: string;
  stopped?: Promise<void>;
  onStopped?: () => void;
  child?: ChildProcessWithoutNullStreams | null;
  reader?: MessageReader;
  awaitingInitialize?: boolean;
  initializeId?: string | number | null;
  idleTimer?: Timer | null;
  killTimers?: Timer[];
}

/** A session that has not started yet, in `place`, for the window `ownerId`. */
export function newSession({ id, key, ownerId, server, located, now }: { id: string; key: string; ownerId: number; server: ServerDef; located: LocatedServer; now: number }, place: Place): Session {
  return {
    id,
    key,
    ownerId,
    server,
    located,
    folder: place.folder,
    projectId: place.projectId,
    rootUri: pathToFileURL(place.folder).href.replace(/\/$/, ''),
    openDocs: new Set(),
    progress: new Map(),
    crashes: [],
    lastUsed: now,
    state: 'starting',
    message: '',
  };
}

/** What the window is given about a session, for the language of the file it opened. */
export function describeSession(s: Session, languageId: string): LspSessionInfo {
  return {
    sessionId: s.id,
    serverId: s.server.id,
    label: s.server.label,
    languageId,
    rootUri: s.rootUri,
    folder: s.folder,
    projectId: s.projectId,
    state: s.state,
    message: s.message,
    timeout: s.server.timeout || DEFAULT_TIMEOUT,
  };
}

/** The server's process: a Windows script (.cmd, .bat) goes through the shell, quoted. */
export function spawnServer(spawn: SpawnFn, located: LocatedServer, options: { cwd: string; env: NodeJS.ProcessEnv; platform: string }): ChildProcessWithoutNullStreams {
  const { cwd, env, platform } = options;
  if (platform !== 'win32' || !/\.(cmd|bat)$/i.test(located.path)) return spawn(located.path, located.args, { cwd, env, windowsHide: true });
  const quote = (arg: string): string => (/[\s"]/.test(arg) ? `"${arg.replace(/"/g, '\\"')}"` : arg);
  return spawn(`"${located.path}"`, located.args.map(quote), { cwd, env, shell: true, windowsHide: true });
}
