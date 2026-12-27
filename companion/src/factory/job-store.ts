// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { useCallback } from 'react';
import { create } from 'zustand';

import type { AskPlace, ComposerMode } from '@axiboard/shared/factory-job-actions';
import type { Form } from '@axiboard/shared/factory-settings-draft';
import type { FactoryJobDto } from '@axiboard/shared/remote/dto-factory';
import type { FactoryView } from './run-model';

/** What the user is saying to a job in the box of words: to which job, what it is (an answer, feedback...), who draws the box, and the words. */
export type Writing = { job: Pick<FactoryJobDto, 'id' | 'stage'>; mode: ComposerMode; owner: string; text: string };

/** The job a widget of the Overview asked to see: where it asks for the user in the inbox, or, without a place, its panel. A new object at each ask. */
export type Asked = { jobId: string; at?: AskPlace | undefined };

// What a project's Factory tab keeps: the job that is open on its own screen, the view of its bar, the settings form being edited, and
// the words being written in a box (to a job, or the question of Ask the factory).
// It lives here, not in the tab, so that a refresh of the tab keeps it, the banner over a pull request (and the Timeline) can open a
// job from another screen, and a connection that drops, which takes the tab away until it is back, leaves the user's edit where it was.

type JobStore = {
  open: Record<string, string | null>;
  show: (projectId: string, jobId: string | null) => void;
  forms: Record<string, Form | null>;
  edit: (projectId: string, form: Form | null) => void;
  views: Record<string, FactoryView>;
  view: (projectId: string, view: FactoryView) => void;
  writing: Record<string, Writing | null>;
  write: (projectId: string, writing: Writing | null) => void;
  say: (projectId: string, text: string) => void;
  asked: Record<string, Asked | null>;
  seek: (projectId: string, asked: Asked | null) => void;
  asking: Record<string, string | null>;
  ask: (projectId: string, text: string | null) => void;
};

export const useJobStore = create<JobStore>((set) => ({
  open: {},
  show: (projectId, jobId) => set((store) => (store.open[projectId] === jobId ? store : { open: { ...store.open, [projectId]: jobId } })),
  forms: {},
  edit: (projectId, form) => set((store) => ({ forms: { ...store.forms, [projectId]: form } })),
  views: {},
  view: (projectId, view) => set((store) => ({ views: { ...store.views, [projectId]: view } })),
  writing: {},
  write: (projectId, writing) => set((store) => ({ writing: { ...store.writing, [projectId]: writing } })),
  say: (projectId, text) =>
    set((store) => {
      const writing = store.writing[projectId];
      return writing ? { writing: { ...store.writing, [projectId]: { ...writing, text } } } : store;
    }),
  asked: {},
  seek: (projectId, asked) => set((store) => ({ asked: { ...store.asked, [projectId]: asked } })),
  asking: {},
  ask: (projectId, text) => set((store) => ({ asking: { ...store.asking, [projectId]: text } })),
}));

/** The settings form being edited in a project's Factory tab (null when none is), and the way to change it. */
export function useFormDraft(projectId: string): [Form | null, (form: Form | null) => void] {
  const form = useJobStore((store) => store.forms[projectId] ?? null);
  const edit = useJobStore((store) => store.edit);
  return [form, useCallback((next: Form | null) => edit(projectId, next), [edit, projectId])];
}

/** The view of the bar the project's Factory tab is on (Jobs when none was chosen), and the way to choose another. */
export function useFactoryView(projectId: string): [FactoryView, (view: FactoryView) => void] {
  const view = useJobStore((store) => store.views[projectId] ?? 'jobs');
  const choose = useJobStore((store) => store.view);
  return [view, useCallback((next: FactoryView) => choose(projectId, next), [choose, projectId])];
}

/** The job open in a project's Factory tab, and the way to open another or close it (null). */
export function useOpenJob(projectId: string): [string | null, (jobId: string | null) => void] {
  const id = useJobStore((store) => store.open[projectId] ?? null);
  const show = useJobStore((store) => store.show);
  return [id, useCallback((jobId: string | null) => show(projectId, jobId), [show, projectId])];
}

/**
 * The words being written to a job in a project, and the way to start writing, to change the words and to stop. `writing` is null while
 * nobody writes, or when the box is drawn by another part of the screen (`owner`): the banner over a pull request, the list of jobs and an
 * open job each draw their own, and only the one that was asked shows it.
 */
export function useWriting(projectId: string, owner: string): { writing: Writing | null; start: (job: Writing['job'], mode: ComposerMode) => void; say: (text: string) => void; stop: () => void } {
  const entry = useJobStore((store) => store.writing[projectId] ?? null);
  const write = useJobStore((store) => store.write);
  const say = useJobStore((store) => store.say);
  return {
    writing: entry && entry.owner === owner ? entry : null,
    start: useCallback((job, mode) => write(projectId, { job, mode, owner, text: '' }), [write, projectId, owner]),
    say: useCallback((text: string) => say(projectId, text), [say, projectId]),
    stop: useCallback(() => write(projectId, null), [write, projectId]),
  };
}

/** Who draws the box of what is said to a job of the list. */
export const LIST = 'list';

/** Has the Factory tab show a job: its panel, or its entry in the list with the box of its answer open, or its spec. */
export function seekJob(projectId: string, asked: Asked): void {
  const { view, show, seek, write, writing } = useJobStore.getState();
  view(projectId, 'jobs');
  show(projectId, asked.at ? null : asked.jobId);
  seek(projectId, asked);
  if (asked.at !== 'answer') return;
  const now = writing[projectId];
  // The words already in the box of this answer stay.
  const isSame = now?.owner === LIST && now.mode === 'answer' && now.job.id === asked.jobId;
  if (!isSame) write(projectId, { job: { id: asked.jobId, stage: 'needs-info' }, mode: 'answer', owner: LIST, text: '' });
}

/** The question in the Ask the factory box of a project (null while the box is closed), and the way to open it (''), to change it and to close it (null). */
export function useAsking(projectId: string): [string | null, (text: string | null) => void] {
  const text = useJobStore((store) => store.asking[projectId] ?? null);
  const ask = useJobStore((store) => store.ask);
  return [text, useCallback((next: string | null) => ask(projectId, next), [ask, projectId])];
}
