// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// New pull request…: the dialog behind the Pull Requests tab's button. The
// branch to merge (compare) and the one to merge into (base) are typed with
// the repository's branches offered as one types, then the title, the
// description and whether it starts as a draft. The tab gives it what it
// needs (`api`), so this file reads nothing of the tab's own state.
import { useEffect, useRef, useState } from 'react';
import type { ReactElement } from 'react';
import { FormDialog } from '../../ui/FormDialog';
import { openPrOverlay } from './detail-dialogs';
import type { BranchesResult } from './detail-dialogs';

/** What the dialog reads and does, from the tab. */
export type NewPrApi = {
  /** The repository's branches matching `query`. */
  branches: (query: string | null) => Promise<BranchesResult>;
  /** One pull request, created: `{ ok, message, number, url }` or `{ error }`. */
  create: (fields: NewPrFields) => Promise<NewPrAnswer>;
};

/** What the fields hold: read when the dialog is submitted. */
export type NewPrFields = { base: string; head: string; title: string; body: string; draft: boolean };
export type NewPrAnswer = { ok?: boolean; error?: string; message?: string; number?: number | null; url?: string | null } | null | undefined;

const BRANCH_LIST = 'pr-new-branches';

/**
 * The branches offered in the two branch fields: asked for once when the dialog opens (the default
 * one fills an empty base), and again 250 ms after the last key (`ask`). What was offered stays
 * offered: the list is a datalist, not the choice.
 */
function useBranchOffers(form: NewPrFields, read: (query: string | null) => Promise<BranchesResult>, onDefault: (name: string) => void): { names: string[]; error: string | null; ask: (value: string) => void } {
  const [names, setNames] = useState<string[]>([]);
  const [error, setError] = useState<string | null>(null);
  const request = useRef(0);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const alive = useRef(true);
  const started = useRef(false);

  const fetchBranches = (query: string | null, first = false): void => {
    const mine = ++request.current;
    void read(query).then((answer) => {
      if (mine !== request.current || !alive.current) return;
      if (!answer.ok) {
        setError(answer.error || 'The branches could not be read.');
        return;
      }
      setError(null);
      setNames((before) => [...new Set([...(answer.branches || []), ...before])]);
      if (first && answer.defaultBranch && !form.base) onDefault(answer.defaultBranch);
    });
  };

  useEffect(() => {
    alive.current = true;
    if (!started.current) {
      started.current = true;
      fetchBranches(null, true);
    }
    return () => {
      alive.current = false;
      clearTimeout(timer.current);
    };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps -- once, when the dialog opens

  const ask = (value: string): void => {
    clearTimeout(timer.current);
    timer.current = setTimeout(() => fetchBranches(value.trim() || null), 250);
  };
  return { names, error, ask };
}

type BodyProps = Readonly<{ repo: string; form: NewPrFields; read: (query: string | null) => Promise<BranchesResult> }>;

/** The list the two branch fields offer, and why it could not be read. */
function BranchOffers({ names, error }: Readonly<{ names: string[]; error: string | null }>): ReactElement {
  return (
    <>
      <datalist id={BRANCH_LIST}>
        {names.map((name) => (
          <option key={name} value={name} />
        ))}
      </datalist>
      {error ? <div className="gg-field-hint is-error">{error}</div> : null}
    </>
  );
}

/** The two branches (compare and base), with the repository's branches offered in both. */
function BranchFields({ form, read }: Omit<BodyProps, 'repo'>): ReactElement {
  const [base, setBase] = useState('');
  const { names, error, ask } = useBranchOffers(form, read, (name) => {
    form.base = name;
    setBase(name);
  });
  return (
    <>
      <div className="gg-field">
        <label className="gg-field-label" htmlFor="pr-new-head">
          Branch to merge (compare)
        </label>
        <input
          id="pr-new-head"
          className="gg-field-input"
          type="text"
          list={BRANCH_LIST}
          placeholder="feature-branch"
          autoComplete="off"
          spellCheck={false}
          onInput={(e) => {
            form.head = e.currentTarget.value.trim();
            ask(form.head);
          }}
        />
      </div>
      <div className="gg-field">
        <label className="gg-field-label" htmlFor="pr-new-base">
          Merge into (base)
        </label>
        <input
          id="pr-new-base"
          className="gg-field-input"
          type="text"
          list={BRANCH_LIST}
          placeholder="main"
          autoComplete="off"
          spellCheck={false}
          value={base}
          onChange={(e) => {
            form.base = e.currentTarget.value.trim();
            setBase(e.currentTarget.value);
            ask(form.base);
          }}
        />
      </div>
      <BranchOffers names={names} error={error} />
    </>
  );
}

/** The fields of the dialog: the repository, the branches, the title, the description and the draft box. */
function NewPrBody({ repo, form, read }: BodyProps): ReactElement {
  return (
    <>
      <div className="pr-dialog-branches mono">{repo}</div>
      <BranchFields form={form} read={read} />
      <div className="gg-field">
        <label className="gg-field-label" htmlFor="pr-new-title">
          Title
        </label>
        <input
          id="pr-new-title"
          className="gg-field-input"
          type="text"
          autoComplete="off"
          onInput={(e) => {
            form.title = e.currentTarget.value;
          }}
        />
      </div>
      <div className="gg-field">
        <label className="gg-field-label" htmlFor="pr-new-body">
          Description
        </label>
        <textarea
          id="pr-new-body"
          className="gg-field-input pr-review-text"
          rows={6}
          placeholder="Markdown is supported"
          onChange={(e) => {
            form.body = e.target.value;
          }}
        ></textarea>
      </div>
      <label className="gg-checkbox">
        <input
          id="pr-new-draft"
          type="checkbox"
          onChange={(e) => {
            form.draft = e.currentTarget.checked;
          }}
        />
        <span>Create as a draft</span>
      </label>
    </>
  );
}

/**
 * Opens the dialog. `onCreated` runs once GitHub has made the pull request,
 * with its answer; `onClosed` when the dialog goes, made or not.
 */
export function openNewPullRequest({ repo, api, onCreated, onClosed }: Readonly<{ repo: string; api: NewPrApi; onCreated: (answer: NonNullable<NewPrAnswer>) => void; onClosed: () => void }>): void {
  const form: NewPrFields = { base: '', head: '', title: '', body: '', draft: false };
  openPrOverlay((close) => (
    <FormDialog
      title="New pull request"
      className="pr-dialog"
      primaryLabel="Create pull request"
      focusSelector="#pr-new-head"
      onCancel={() => {
        close();
        onClosed();
      }}
      onSubmit={async () => {
        if (!form.head) throw new Error('Name the branch to merge.');
        if (!form.base) throw new Error('Name the branch to merge into.');
        if (form.head === form.base) throw new Error('Choose two different branches.');
        if (!form.title.trim()) throw new Error('Write a title.');
        const answer = await api.create({ ...form, head: form.head, base: form.base });
        if (!answer?.ok) throw new Error(answer?.error || 'GitHub did not create the pull request.');
        close();
        onClosed();
        onCreated(answer);
      }}
    >
      <NewPrBody repo={repo} form={form} read={(query) => api.branches(query)} />
    </FormDialog>
  ));
}
