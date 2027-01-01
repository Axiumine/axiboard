// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The language server of the file on screen, as the desktop's editor joins one: asked for when the file opens, told the
// text as it changes, left when it closes (the engine stops a server with no file open after a while). It says why there
// is none where there is something to do about it.
import { useCallback, useEffect, useRef, useState, type Dispatch, type SetStateAction } from 'react';
import type { Link } from '../../link/link';
import { useEngineEvent, useShell } from '../../ui/hooks';
import { clientFor, type DocListener, type LspClient, type OpenDoc, type SessionInfo } from './code-client';
import { useCodeDialogs } from './code-dialogs';
import { pathOfUri, uriOfPath } from './code-uri';

export interface ServerStatus {
  readonly state: string;
  readonly label?: string | undefined;
  readonly message?: string | undefined;
  /** The command that installs a server that is not there, and the program looked for. */
  readonly install?: string | undefined;
  readonly command?: string | undefined;
  readonly projectId?: string | undefined;
  readonly sessionId?: string | undefined;
}

export interface Joined {
  readonly client: LspClient;
  readonly uri: string;
  /** The folder the server works in. */
  readonly root: string;
}

interface State {
  readonly status: ServerStatus | null;
  readonly joined: Joined | null;
  readonly diagnostics: readonly unknown[];
}

export interface LanguageServer extends State {
  /** Sends the text at once, before a question about it. */
  readonly flush: (text: string) => void;
  /** Asks for a server again. */
  readonly retry: () => void;
}

const NONE: State = { status: null, joined: null, diagnostics: [] };
const PAUSE_MS = 200;
const ELSEWHERE = 'The language server is serving another editor of this file';
/** Nothing is said for a file no server is for, outside a project, or with the servers switched off. */
const SILENT: ReadonlySet<string> = new Set(['no-server', 'outside-project', 'switched-off']);

interface Entry {
  readonly link: Link;
  readonly path: string;
  readonly text: () => string;
  readonly set: Dispatch<SetStateAction<State>>;
  readonly note: (message: string) => void;
  readonly opened: (doc: OpenDoc) => void;
}

type Refused = Extract<NonNullable<Awaited<ReturnType<typeof askFor>>>, { unavailable: string }>;

const askFor = (link: Link, path: string) => link.computer('lsp-open', path);

function refused({ set }: Entry, { unavailable, label = 'Language server', error, install, command, projectId }: Refused): void {
  set({ ...NONE, status: SILENT.has(unavailable) ? null : { state: unavailable, label, message: error, install, command, projectId } });
}

/** Joins the client of the session and opens the file there, once no other editor has it. Answers how to leave. */
function enter(entry: Entry, info: SessionInfo & { label?: string | undefined; projectId?: string | undefined }): () => void {
  const client = clientFor(entry.link, info);
  const uri = uriOfPath(entry.path);
  const status: ServerStatus = { state: info.state ?? 'starting', message: info.message, label: info.label, projectId: info.projectId, sessionId: info.sessionId };
  const listener: DocListener = {
    diagnostics: (diagnostics) => entry.set((was) => ({ ...was, diagnostics })),
    // A server that stopped is joined no more: its problems go with it, and it can be started again.
    state: ({ state, message }) =>
      entry.set((was) => {
        if (state === 'stopped') return { status: { ...status, sessionId: undefined, state, message }, joined: null, diagnostics: [] };
        return { ...was, status: { ...status, state, message } };
      }),
    note: entry.note,
  };
  let doc: OpenDoc | null = null;
  let unwait = (): void => undefined;
  const take = (): void => {
    unwait();
    doc = client.open(uri, info.languageId, entry.text(), listener);
    if (!doc) {
      entry.set({ ...NONE, status: { ...status, state: 'elsewhere', message: ELSEWHERE } });
      unwait = client.whenFree(uri, take);
      return;
    }
    entry.opened(doc);
    entry.set({ status, joined: { client, uri, root: pathOfUri(info.rootUri) }, diagnostics: [] });
  };
  take();
  return () => {
    unwait();
    doc?.close();
  };
}

function join(entry: Entry): () => void {
  let left = false;
  let leave = (): void => undefined;
  entry.set(NONE);
  // An engine that cannot be asked leaves the file with no server, and nothing to say.
  askFor(entry.link, entry.path).then(
    (answer) => {
      if (left || !answer) return;
      if (answer.unavailable === undefined) leave = enter(entry, answer);
      else refused(entry, answer);
    },
    () => undefined,
  );
  return () => {
    left = true;
    leave();
  };
}

export function useLanguageServer(path: string, text: string): LanguageServer {
  const { link } = useShell();
  const dialogs = useCodeDialogs();
  const [state, setState] = useState(NONE);
  const [attempt, setAttempt] = useState(0);
  const doc = useRef<OpenDoc | null>(null);
  const latest = useRef(text);
  latest.current = text;
  const retry = useCallback(() => setAttempt((n) => n + 1), []);
  useEngineEvent(({ event }) => {
    if (event === 'language-servers-changed') retry();
  });
  useEffect(() => {
    const opened = (joined: OpenDoc): void => {
      doc.current = joined;
    };
    const leave = join({ link, path, text: () => latest.current, set: setState, note: (message) => dialogs.notice(message), opened });
    return () => {
      doc.current = null;
      leave();
    };
  }, [link, path, dialogs, attempt]);
  useEffect(() => {
    const timer = setTimeout(() => doc.current?.change(text), PAUSE_MS);
    return () => clearTimeout(timer);
  }, [text]);
  const flush = useCallback((now: string) => doc.current?.change(now), []);
  return { ...state, flush, retry };
}
