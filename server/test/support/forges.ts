// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// For the tests of the forge views' actions without drawing them: dialogs that answer from a script, and the context a
// change takes.
import type { RepoRef } from '@axiboard/shared/issues-model';
import type { Dialogs } from '../../src/ui/contract';
import type { Change, Changed } from '../../src/views/forges/hooks';
import type { Repo } from '../../src/views/forges/repo';
import { createFakeLink, type Answers, type FakeLink, type FakeLinkOptions } from './fake-link';

export interface Asked {
  readonly kind: 'confirm' | 'prompt' | 'pick';
  readonly title: string;
  readonly text?: string | undefined;
  /** The ids of a pick's choices. */
  readonly choices?: readonly string[] | undefined;
  readonly titles?: readonly string[] | undefined;
  readonly initial?: string | undefined;
}

/** What a question is answered with: a boolean for confirm, a string or null for prompt and pick. */
export type Said = string | boolean | null;

export interface Scripted {
  readonly dialogs: Dialogs;
  readonly asked: Asked[];
  readonly notices: { readonly text: string; readonly kind: string }[];
}

/** Each question takes the next answer. */
export function scriptedDialogs(answers: readonly Said[]): Scripted {
  const left = [...answers];
  const asked: Asked[] = [];
  const notices: { text: string; kind: string }[] = [];
  const next = (question: Asked): Said => {
    asked.push(question);
    const answer = left.shift();
    if (answer === undefined) throw new Error(`No answer left for ${question.title}`);
    return answer;
  };
  const text = (question: Asked): string | null => {
    const answer = next(question);
    return typeof answer === 'string' ? answer : null;
  };
  const dialogs: Dialogs = {
    confirm: (question) => Promise.resolve(next({ kind: 'confirm', title: question.title, text: question.text }) === true),
    prompt: (question) => Promise.resolve(text({ kind: 'prompt', title: question.title, text: question.label, initial: question.initial })),
    pick: ({ title, choices, initial }) => Promise.resolve(text({ kind: 'pick', title, choices: choices.map((one) => one.id), titles: choices.map((one) => one.title), initial })),
    notice: (said, kind = 'info') => {
      notices.push({ text: said, kind });
    },
  };
  return { dialogs, asked, notices };
}

export interface Sent {
  readonly done: string;
  readonly failed: string;
  readonly answer: Changed;
}

export interface Harnessed extends Scripted {
  readonly link: FakeLink;
  readonly change: Change;
  readonly sent: Sent[];
  readonly copied: string[];
  readonly copy: (text: string) => boolean;
  readonly ref: RepoRef;
}

export const REF: RepoRef = { projectId: 'p1', folder: '/work/repo', remote: undefined };

/** The context of a change: a fake link, scripted dialogs, and a change that keeps what it was answered. */
export function harness(answers: Answers = {}, said: readonly Said[] = [], options: FakeLinkOptions = {}): Harnessed {
  const scripted = scriptedDialogs(said);
  const sent: Sent[] = [];
  const copied: string[] = [];
  const change: Change = {
    busy: false,
    ready: () => true,
    send: async (run, done, failed) => {
      const answer = await run();
      sent.push({ done, failed, answer });
      return answer.ok !== false && !answer.error;
    },
  };
  const copy = (text: string): boolean => {
    copied.push(text);
    return true;
  };
  return { ...scripted, link: createFakeLink(answers, options), change, sent, copied, copy, ref: REF };
}

/** The answer that says which repositories of the project are on each service. */
export const forgesAnswer = (repositories: readonly { path: string; github?: boolean; gitlab?: boolean; otherHosts?: string[] }[]) => ({
  ok: true,
  repositories: repositories.map(({ path, github = false, gitlab = false, otherHosts = [] }) => ({ path, github, gitlab, otherHosts })),
});

/** What a forge view hands its lists: the repository as it is, pinned to itself, with no remote to offer. */
export const repoOf = (given: Partial<Repo> = {}): Repo => {
  const ref = given.ref ?? REF;
  return { pinned: ref, folders: [ref.folder], shown: [ref.folder], refOf: (folder) => ({ ...ref, folder }), offerRemotes: () => undefined, ...given, ref };
};

/** A change that is never on its way and is always done, for what sends none of its own. */
export const idleChange: Change = { busy: false, ready: () => true, send: () => Promise.resolve(true) };

/** A context while a change of it is still on its way: nothing is asked and nothing sent. */
export const whileSending = <T extends { readonly change: Change }>(context: T): T => ({ ...context, change: { ...context.change, busy: true, ready: () => false } });
