// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What a row of the plan or of the todos needs of a project's factory: whether it is on, which items
// are marked and the jobs. Every row asks through useFactoryProject, but the state is read once per
// change and shared: one request however many rows are drawn.
import { useCallback, useSyncExternalStore } from 'react';
import type { FactoryActionRequest, FactoryApi } from '../../../common/ipc/factory-api';
import type { FactoryJobView } from '../../../common/factory/types';
import { alertOnTarget } from '../../ui/overlay-target';
import { factoryApi } from './api';
import { errorMessage } from './use-request';

export interface FactoryProject {
  enabled: boolean;
  /** Work item keys marked for the factory. */
  marks: Set<string>;
  jobs: FactoryJobView[];
  /** The folder whose repository the factory reads its issues from, and where a job works when the item names no folder. */
  defaultFolder: string | null;
}

interface Entry {
  value: FactoryProject | null;
  listeners: Set<() => void>;
  /** A read is waiting for the end of the tick (the rows hear the same change together). */
  queued: boolean;
  running: boolean;
  /** A change came while a read was on its way. */
  again: boolean;
  /** The one subscription to the project's changes: it starts with the first row and stops with the last. */
  unsubscribe: (() => void) | null;
}

const entries = new Map<string, Entry>();

function entryOf(projectId: string): Entry {
  let entry = entries.get(projectId);
  if (!entry) {
    entry = { value: null, listeners: new Set(), queued: false, running: false, again: false, unsubscribe: null };
    entries.set(projectId, entry);
  }
  return entry;
}

/** Old test fakes and the golden harnesses have no factory in window.api. */
const hasFactory = (): boolean => typeof (window.api as Partial<FactoryApi> | undefined)?.getFactoryState === 'function';

/** A change came while the read was on its way (read through a function: the loop sets the flag, TypeScript does not see it change). */
const changedMeanwhile = (entry: Entry): boolean => entry.again;

async function read(projectId: string): Promise<FactoryProject | null> {
  try {
    const state = await factoryApi().getFactoryState(projectId);
    if ('error' in state) return null;
    return { enabled: state.settings.enabled, marks: new Set(state.marks), jobs: state.jobs, defaultFolder: state.defaultFolder ?? null };
  } catch {
    return null;
  }
}

async function load(projectId: string, entry: Entry): Promise<void> {
  if (entry.running) {
    entry.again = true;
    return;
  }
  entry.running = true;
  do {
    entry.again = false;
    entry.value = await read(projectId);
    entry.listeners.forEach((listener) => listener());
  } while (changedMeanwhile(entry));
  entry.running = false;
}

/** Read the project's state again, once for the changes of this tick. */
function request(projectId: string): void {
  const entry = entryOf(projectId);
  if (entry.queued || !hasFactory()) return;
  entry.queued = true;
  queueMicrotask(() => {
    entry.queued = false;
    void load(projectId, entry);
  });
}

/** A row came: the first one of the project starts listening for its changes. */
function join(projectId: string, entry: Entry, listener: () => void): () => void {
  entry.listeners.add(listener);
  if (entry.unsubscribe === null && hasFactory()) {
    entry.unsubscribe = factoryApi().onFactoryChanged((changed) => {
      if (changed === projectId) request(projectId);
    });
  }
  request(projectId);
  return () => {
    entry.listeners.delete(listener);
    if (entry.listeners.size === 0) {
      entry.unsubscribe?.();
      entry.unsubscribe = null;
    }
  };
}

/** The project's factory, or null while it is read, when there is none to ask or when main answered an error. */
export function useFactoryProject(projectId: string): FactoryProject | null {
  const entry = entryOf(projectId);
  const subscribe = useCallback((listener: () => void) => join(projectId, entry, listener), [entry, projectId]);
  return useSyncExternalStore(subscribe, () => entry.value);
}

/** An action of a row (mark, enqueue); a failure, of main or of the call, is told to the user. */
export async function actOnFactory(projectId: string, action: FactoryActionRequest): Promise<void> {
  try {
    const answer = await factoryApi().factoryAction(projectId, action);
    if ('error' in answer) alertOnTarget(answer.error);
  } catch (cause) {
    alertOnTarget(errorMessage(cause));
  }
}
