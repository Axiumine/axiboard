// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The dialogs of an open pull request (Review changes, Delete comment, Change
// base branch): their bodies as React, in the app's form dialog (<FormDialog>,
// ui/FormDialog.tsx). A dialog is drawn by a root of its own, on no element of
// the page: <FormDialog> puts its overlay at the end of the body, where the
// legacy openFormDialog appended it, and the view's repaints do not touch it.
import { StrictMode, useEffect, useRef, useState } from 'react';
import type { ReactElement } from 'react';
import { flushSync } from 'react-dom';
import { createRoot } from 'react-dom/client';
import type { MaybeText } from './commits-checks-helpers';

export type PrOverlayHandle = { close(): void };

/**
 * Draws what `render` gives, before returning, in a root of its own, and gives
 * it `close`, which takes it out of the page again.
 */
export function openPrOverlay(render: (close: () => void) => ReactElement): PrOverlayHandle {
  const root = createRoot(document.createDocumentFragment());
  let closed = false;
  const close = (): void => {
    if (closed) return;
    closed = true;
    flushSync(() => root.unmount());
  };
  flushSync(() => root.render(<StrictMode>{render(close)}</StrictMode>));
  return { close };
}

// --- Review changes ---

/** What the review dialog's fields hold: read when it is submitted. */
export type ReviewForm = { body: string; event: string };

type ReviewEventProps = Readonly<{ value: string; title: string; hint: string; checked?: boolean; mine: boolean; form: ReviewForm | undefined }>;

/** One way of sending the review; on one's own pull request only Comment is there to choose. */
function ReviewEvent({ value, title, hint, checked = false, mine, form }: ReviewEventProps): ReactElement {
  const off = mine && value !== 'COMMENT';
  return (
    <label className={`pr-review-event${off ? ' is-off' : ''}`}>
      <input
        type="radio"
        name="pr-review-event"
        value={value}
        defaultChecked={checked}
        disabled={off ? true : undefined}
        onChange={
          form
            ? () => {
                form.event = value;
              }
            : undefined
        }
      />
      <span>
        <b>{title}</b>
        <small>{hint}</small>
      </span>
    </label>
  );
}

/** The body of Review changes: the text, then Comment, Approve or Request changes (the last two not on one's own pull request). */
export function PrReviewBody({ mine = false, form }: Readonly<{ mine?: boolean; form?: ReviewForm }>): ReactElement {
  return (
    <>
      <div className="gg-field">
        <label className="gg-field-label" htmlFor="pr-review-body">
          Your review
        </label>
        <textarea
          id="pr-review-body"
          className="gg-field-input pr-review-text"
          rows={6}
          placeholder="Leave a comment (⌘↵ submits)"
          onChange={
            form
              ? (e) => {
                  form.body = e.target.value;
                }
              : undefined
          }
        ></textarea>
      </div>
      <div className="gg-field pr-review-events" role="radiogroup" aria-label="Review">
        <ReviewEvent value="COMMENT" title="Comment" hint="General feedback, without approving." checked mine={mine} form={form} />
        <ReviewEvent value="APPROVE" title="Approve" hint="Feedback, and approval to merge." mine={mine} form={form} />
        <ReviewEvent value="REQUEST_CHANGES" title="Request changes" hint="Feedback that must be addressed before merging." mine={mine} form={form} />
        {mine ? <div className="gg-field-hint">GitHub does not let you approve or request changes on your own pull request.</div> : null}
      </div>
    </>
  );
}

// --- Delete comment ---

export function PrDeleteBody({ author }: Readonly<{ author: MaybeText }>): ReactElement {
  return (
    <p className="gg-dialog-hint">
      {'The comment by '}
      <b>{author}</b>
      {' is deleted on GitHub. It cannot be brought back.'}
    </p>
  );
}

// --- Change base ---

export type BranchesResult = { ok?: boolean; error?: string; branches?: string[]; defaultBranch?: string; totalCount?: number };

/** The branches found for what is typed: asked for when the dialog opens, then 250 ms after the last key. */
function useBranchSearch(read: (query: string | null) => Promise<BranchesResult>): { result: BranchesResult | null; search: (value: string) => void } {
  const [result, setResult] = useState<BranchesResult | null>(null);
  const request = useRef(0);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const alive = useRef(true);

  const ask = (query: string | null): void => {
    const mine = ++request.current;
    void read(query).then((answer) => {
      if (mine === request.current && alive.current) setResult(answer);
    });
  };

  const started = useRef(false);
  useEffect(() => {
    alive.current = true;
    // The branches are asked for once, when the dialog opens.
    if (!started.current) {
      started.current = true;
      ask(null);
    }
    return () => {
      alive.current = false;
      clearTimeout(timer.current);
    };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps -- once, when the dialog opens

  const search = (value: string): void => {
    clearTimeout(timer.current);
    timer.current = setTimeout(() => ask(value.trim() || null), 250);
  };
  return { result, search };
}

type BaseListProps = Readonly<{
  result: BranchesResult | null;
  pr: { head?: string; base?: string };
  choices: (result: BranchesResult, pr: { head?: string; base?: string }) => string[];
  onChoose: (name: string | null) => void;
}>;

/** The branches to choose from, or why there are none. */
function BaseList({ result, pr, choices, onChoose }: BaseListProps): ReactElement {
  const [chosen, setChosen] = useState<string | null>(null);
  if (!result)
    return (
      <div className="pr-muted">
        <span className="git-loading-dot"></span>Reading branches…
      </div>
    );
  if (!result.ok) return <div className="pr-muted is-error">{result.error || 'The branches could not be read.'}</div>;
  const names = choices(result, pr);
  if (!names.length) return <div className="pr-muted">No other branch matches.</div>;
  return (
    <>
      {names.map((name) => (
        <button
          key={name}
          type="button"
          className={`pr-base-option${name === chosen ? ' on' : ''}`}
          role="option"
          aria-selected={name === chosen}
          data-branch={name}
          onClick={() => {
            setChosen(name);
            onChoose(name);
          }}
        >
          <span className="mono">{name}</span>
          {name === result.defaultBranch ? <span className="pr-flag">default</span> : null}
        </button>
      ))}
      {(result.totalCount ?? 0) > names.length + 2 ? <div className="pr-muted">Type to find the others.</div> : null}
    </>
  );
}

/**
 * Change base…: the repository's branches, searched as one types (`read`, 250 ms
 * after the last key), the current base and the head left out (`choices`).
 */
export function PrChangeBaseBody({
  pr,
  choices,
  read,
  onChoose,
}: Readonly<{
  pr: { title?: string; number: number; head?: string; base?: string };
  choices: (result: BranchesResult, pr: { head?: string; base?: string }) => string[];
  read: (query: string | null) => Promise<BranchesResult>;
  onChoose: (name: string | null) => void;
}>): ReactElement {
  const { result, search } = useBranchSearch(read);
  return (
    <>
      <div className="pr-dialog-pr">
        <span className="pr-dialog-title">{pr.title}</span>
        <span className="pr-number">{`#${pr.number}`}</span>
      </div>
      <div className="pr-dialog-branches mono">{`${pr.head} → ${pr.base}`}</div>
      <div className="gg-field">
        <label className="gg-field-label" htmlFor="pr-base-search">
          New base branch
        </label>
        <input id="pr-base-search" className="gg-field-input" type="text" placeholder="Find a branch" autoComplete="off" spellCheck={false} onInput={(e) => search(e.currentTarget.value)} />
      </div>
      <div className="pr-base-list" id="pr-base-list" role="listbox" aria-label="Branches">
        <BaseList result={result} pr={pr} choices={choices} onChoose={onChoose} />
      </div>
      <p className="gg-dialog-warning">Some commits from the old base branch may be removed from the timeline, and old review comments may become outdated.</p>
    </>
  );
}
