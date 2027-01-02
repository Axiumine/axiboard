// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What a Git Graph action asks before it runs: the fields of its dialog, with what each starts from, its warning, and
// what is run once they are filled. One form for each dialog of the desktop (git-graph-forms.ts, git-graph-ref-forms.ts
// and git-graph-tree-forms.ts): the desktop, the phone app and the terminal draw the same one, each in its own way.
//
// Shared with the phone app and Axiboard Server: no DOM, no Node.
import { refNameError, substituteSpaces } from './git-ref-name';

/** What an action answers: git's error, or what it did. */
type FormAnswer = { ok?: boolean; error?: string; [key: string]: unknown };

/** What is written in each field, by its id. */
type FormValues = Readonly<Record<string, string | boolean | readonly string[]>>;

type FieldBase = {
  id: string;
  /** Left out, it is always there: a field that follows another (the remotes, once "Push to remote" is ticked). */
  shown?: (values: FormValues) => boolean;
  /** Left out, it can always be written. */
  enabled?: (values: FormValues) => boolean;
};
/** `name`: a branch or a tag is called so, and the form opens on it. */
type TextField = FieldBase & { kind: 'text'; label: string; value: string; placeholder?: string; lines?: true; name?: true };
type CheckField = FieldBase & { kind: 'check'; label: string; value: boolean };
type ChoiceField = FieldBase & { kind: 'choice'; label: string; value: string; options: readonly { value: string; label: string }[] };
type RemotesField = FieldBase & { kind: 'remotes'; names: readonly string[]; value: readonly string[] };
type FormField = TextField | CheckField | ChoiceField | RemotesField;

/** How a form runs its actions and asks a second time: each app has its own. */
type FormIo = {
  run: (actionId: string, params: Record<string, unknown>) => Promise<FormAnswer>;
  /** The same action once for each of these, such as a push to several remotes: every error, one under another. */
  runEach: (actionId: string, list: readonly Record<string, unknown>[]) => Promise<FormAnswer>;
  /** "Are you sure?" with this text. */
  confirm: (text: string) => Promise<boolean>;
};

type ActionForm = {
  /** Its name in the page of the desktop, where each field is `gg-<form>-<field>`. */
  id: string;
  title: string;
  /** What its button says. */
  submit: string;
  danger?: true;
  /** It asks by itself before it throws work away (`confirm`), so nothing more is to be asked before it is sent. */
  asksAgain?: true;
  /** What happens, to read before the button; `hint` only explains. */
  warning?: string;
  hint?: string;
  fields: readonly FormField[];
  /** Why what is written cannot be sent, said before anything runs; null when it can. */
  check?: (values: FormValues) => string | null;
  /** Runs it. An error leaves the form open, to correct it or try again; so does null, a no to what it asked. */
  run: (values: FormValues, io: FormIo) => Promise<FormAnswer | null>;
};

/** The user's own defaults of one dialog (the preferences' `dialogDefaults`), and how the spaces of a name are written. */
type FormDefaults = { given?: Readonly<Record<string, unknown>> | null | undefined; spaces?: string | undefined };

/** What each dialog starts from, where the user's preferences say nothing. */
const FORM_DEFAULTS = {
  referenceInputSpaceSubstitution: 'none',
  addTag: { type: 'lightweight', pushToRemote: false },
  createBranch: { checkOut: false },
  cherryPick: { noCommit: false, recordOrigin: false },
  merge: { noFastForward: true, noCommit: false, squashCommits: false, squashMessageFormat: 'default' },
  pullBranch: { noFastForward: false, squashCommits: false, squashMessageFormat: 'default' },
  rebase: { ignoreDate: true, launchInteractiveRebase: false },
  resetCurrentBranchToCommit: { mode: 'mixed' },
  resetUncommittedChanges: { mode: 'mixed' },
  stashUncommittedChanges: { includeUntracked: true },
  applyStash: { reinstateIndex: false },
  popStash: { reinstateIndex: false },
  deleteBranch: { forceDelete: false },
  fetchIntoLocalBranch: { forceFetch: false },
  fetchRemote: { prune: false, pruneTags: false },
  cleanUntracked: { removeDirectories: false },
  pushBranch: { setUpstream: true, force: 'none' },
};

type DefaultsKey = Exclude<keyof typeof FORM_DEFAULTS, 'referenceInputSpaceSubstitution'>;

/** The defaults of one dialog, the user's on top. */
function defaultsFor<K extends DefaultsKey>(key: K, given?: Readonly<Record<string, unknown>> | null): (typeof FORM_DEFAULTS)[K] {
  return { ...FORM_DEFAULTS[key], ...given };
}

/** What the fields of a form start from. */
const startValues = (form: ActionForm): FormValues => Object.fromEntries(form.fields.map((field) => [field.id, field.value]));

const textIn = (values: FormValues, id: string): string => {
  const value = values[id];
  return typeof value === 'string' ? value : '';
};
const isOn = (values: FormValues, id: string): boolean => values[id] === true;
const listIn = (values: FormValues, id: string): readonly string[] => {
  const value = values[id];
  return typeof value === 'object' ? value : [];
};

/** The name written in a field, its spaces as the user's preference says. */
const nameIn = (values: FormValues, id: string, spaces: string | undefined): string => substituteSpaces(textIn(values, id).trim(), spaces ?? FORM_DEFAULTS.referenceInputSpaceSubstitution);

/** A form with a name in its field "name": why git would not take it. */
const nameCheck =
  (spaces: string | undefined) =>
  (values: FormValues): string | null =>
    refNameError(nameIn(values, 'name', spaces));

/** `runEach` of an app that only has `run`. */
function eachInTurn(run: FormIo['run']): FormIo['runEach'] {
  return async (actionId, list) => {
    const errors: string[] = [];
    for (const params of list) {
      const answer = await run(actionId, params);
      if (answer.error) errors.push(answer.error);
    }
    return errors.length ? { error: errors.join('\n'), ok: errors.length < list.length } : { ok: true };
  };
}

export type { ActionForm, CheckField, ChoiceField, FormAnswer, FormDefaults, FormField, FormIo, FormValues, RemotesField, TextField };

export { FORM_DEFAULTS, defaultsFor, startValues, textIn, isOn, listIn, nameIn, nameCheck, eachInTurn };
