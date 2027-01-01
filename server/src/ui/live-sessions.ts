// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The projects, their sessions and what each one is doing, read once and kept by the engine's events, as the phone app
// keeps them: what the side bar and the lists of sessions show.
import { useState } from 'react';
import type { Confirmation, Project } from '@axiboard/shared/remote/dto';
import { applyLiveEvent, liveFromStates, noticesFrom, type Folder, type LiveState, type Notices } from '@axiboard/shared/session-rows';
import { useEngineEvent, useLoaded } from './hooks';

export interface LiveSessions {
  readonly projects: readonly Project[];
  readonly folders: readonly Folder[];
  /** What each running session does, by its id. */
  readonly live: Readonly<Record<string, LiveState>>;
  readonly notices: Notices;
  /** The questions of sessions that wait for a yes or a no. */
  readonly confirmations: readonly Confirmation[];
  readonly loading: boolean;
  readonly error: string | null;
  readonly reload: () => void;
}

const isList = (value: unknown): value is readonly unknown[] => Array.isArray(value);
const isConfirmations = (value: unknown): value is Confirmation[] => Array.isArray(value);

const NO_NOTICES: Notices = { ready: new Set(), attention: new Set() };

/** The states read, then changed by each event until they are read again. */
function useStates(): Readonly<Record<string, LiveState>> {
  const [live, setLive] = useState<Record<string, LiveState>>({});
  const [read, setRead] = useState<unknown>(null);
  const states = useLoaded('session-states', (link) => link.request('get-session-states'), ['projects-changed']);
  if (states.data !== undefined && states.data !== read) {
    setRead(states.data);
    setLive((was) => liveFromStates(isList(states.data) ? states.data : [], was));
  }
  useEngineEvent(({ event, args }) => setLive((was) => applyLiveEvent(was, event, args)));
  return live;
}

function useNotices(): Notices {
  const [sent, setSent] = useState<Notices | null>(null);
  const read = useLoaded('session-notices', (link) => link.request('get-session-notices').then(noticesFrom));
  useEngineEvent(({ event, args }) => {
    if (event === 'session-notices-changed') setSent(noticesFrom(args[0]));
  });
  return sent ?? read.data ?? NO_NOTICES;
}

function useConfirmations(): readonly Confirmation[] {
  const [sent, setSent] = useState<readonly Confirmation[] | null>(null);
  const read = useLoaded('confirmations', (link) => (link.has('get-confirmations') ? link.request('get-confirmations') : Promise.resolve([])));
  useEngineEvent(({ event, args }) => {
    if (event === 'confirmations-changed' && isConfirmations(args[0])) setSent(args[0]);
  });
  return sent ?? read.data ?? [];
}

export function useLiveSessions(): LiveSessions {
  const tree = useLoaded('project-tree', (link) => link.request('get-project-tree', false), ['projects-changed', 'project-note-changed']);
  const folders = useLoaded('projects', (link) => link.request('get-projects', false), ['projects-changed', 'session-detected', 'session-forked', 'process-exited']);
  const live = useStates();
  const notices = useNotices();
  const confirmations = useConfirmations();
  return {
    projects: tree.data?.projects ?? [],
    folders: folders.data ?? [],
    live,
    notices,
    confirmations,
    loading: (tree.loading && !tree.data) || (folders.loading && !folders.data),
    error: tree.error ?? folders.error,
    reload: () => {
      tree.reload();
      folders.reload();
    },
  };
}
