// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The settings of one git folder of the project, and the button that checks the folder can take factory jobs.
import { useState } from 'react';
import type { ReactElement } from 'react';
import type { FolderView } from '../../../common/factory/types';
import type { FactoryPreflight } from '../../../common/ipc/factory-api';
import { factoryApi } from './api';
import { Field } from './Field';
import { LEVEL_LABELS } from './labels';
import { useFactoryRequest } from './use-request';
import type { FolderDraft } from './settings-draft';

interface FolderProps {
  projectId: string;
  folder: string;
  draft: FolderDraft;
  /** What the factory found in the folder: the base branch and the check command it uses when the fields are empty. */
  view: FolderView | undefined;
  onChange: (patch: Partial<FolderDraft>) => void;
}

type PreflightItem = FactoryPreflight['items'][number];

/** One finding: a check that passed, one that failed, or (not blocking) a note that stops nothing. */
function PreflightLine({ item }: Readonly<{ item: PreflightItem }>): ReactElement {
  if (item.ok) return <li className="fx-ok"><span className="fx-pf-mark" role="img" aria-label="ok">✓</span> {item.text}</li>;
  if (item.blocking === false) return <li className="fx-note-item"><span className="fx-pf-mark" role="img" aria-label="note">i</span> {item.text}</li>;
  return <li className="fx-fail"><span className="fx-pf-mark" role="img" aria-label="failed">✗</span> {item.text}</li>;
}

/** What the check found: the items with their marks, and how far jobs may go. */
function PreflightResult({ result }: Readonly<{ result: FactoryPreflight }>): ReactElement {
  return (
    <div className="fx-preflight">
      <ul className="fx-preflight-items">
        {result.items.map(item => <PreflightLine key={item.key} item={item} />)}
      </ul>
      {result.local ? <div className="fx-preflight-note">No GitHub remote: jobs end at a ready branch.</div> : null}
      <div className="fx-preflight-level">{result.maxLevel === null ? 'No job can run here yet.' : `Highest level: ${LEVEL_LABELS[result.maxLevel]}`}</div>
    </div>
  );
}

function Check({ projectId, folder }: Readonly<{ projectId: string; folder: string }>): ReactElement {
  const [result, setResult] = useState<FactoryPreflight | null>(null);
  const { error, busy, run } = useFactoryRequest();
  const check = async (): Promise<void> => {
    await run(async () => {
      const answer = await factoryApi().factoryPreflight(projectId, folder);
      setResult('error' in answer ? null : answer);
      return answer;
    });
  };
  return (
    <div className="fx-check">
      <button type="button" className="fx-btn" disabled={busy} onClick={() => { void check(); }}>Check this folder</button>
      {error === null ? null : <div className="fx-error" role="alert">{error}</div>}
      {result === null ? null : <PreflightResult result={result} />}
    </div>
  );
}

const FOUND = 'found in the repository';
const CHECK_RULE = "Tests, lint, typecheck, build. Run in the job's worktree: exit 0 passes.";

/** The base branch the factory found, when the field is empty and the branch is not one the user set; else ''. */
const foundBase = (draft: FolderDraft, view: FolderView | undefined): string => (draft.baseBranch === '' && view?.baseAuto ? view.baseBranch : '');

/** The check command the factory found, under the same condition. */
const foundCheck = (draft: FolderDraft, view: FolderView | undefined): string => (draft.checkCommand === '' && view?.checkAuto ? view.checkCommand : '');

/** What an empty base branch means: the branch the factory found, or the plain rule. */
function baseHint(draft: FolderDraft, view: FolderView | undefined): string {
  const found = foundBase(draft, view);
  return found === '' ? 'The branch jobs start from and their pull requests go to. Empty means automatic.' : `Automatic: ${found}, ${FOUND}. Type a branch to override it.`;
}

/** What an empty check command means: the command the factory found, that it found none, or the plain rule. */
function checkHint(draft: FolderDraft, view: FolderView | undefined): string {
  if (draft.checkCommand !== '' || !view?.checkAuto) return `${CHECK_RULE} Empty means automatic.`;
  return view.checkCommand === '' ? `${CHECK_RULE} No command was ${FOUND}: set one to run checks.` : `${CHECK_RULE} Automatic: ${view.checkCommand}, ${FOUND}.`;
}

/** The built-in protected paths the engine says, none until it does (or when it says none). */
const builtInOf = (view: FolderView | undefined): readonly string[] => view?.builtInPaths ?? [];

/** What the box of protected paths holds: the user's own lines when the built-in ones are listed apart, else the whole list. */
const protectedHint = (builtIn: readonly string[]): string => (builtIn.length > 0
  ? 'Your own paths, one per line. The built-in ones, listed below, always apply too. A job may not change any of them.'
  : 'One per line. Added to the built-in list, which always applies. A job may not change them.');

/** The built-in protected paths: always on, folded, and only to read. */
function BuiltInPaths({ paths }: Readonly<{ paths: readonly string[] }>): ReactElement | null {
  if (paths.length === 0) return null;
  return (
    <details className="fx-builtin">
      <summary>Built-in paths, always on ({paths.length})</summary>
      <ul className="fx-builtin-list">
        {paths.map(path => <li key={path}><code>{path}</code></li>)}
      </ul>
    </details>
  );
}

export function FolderSection({ projectId, folder, draft, view, onChange }: Readonly<FolderProps>): ReactElement {
  return (
    <section className="fx-folder">
      <h4 className="fx-folder-path">{folder}</h4>
      <Field label="Check command" hint={checkHint(draft, view)}>
        <input
          className="settings-input" type="text" aria-label="Check command" placeholder={foundCheck(draft, view)}
          value={draft.checkCommand} onChange={event => onChange({ checkCommand: event.target.value })}
        />
      </Field>
      <Field label="Setup command" hint="Run once in a new worktree, before anything else (npm ci).">
        <input className="settings-input" type="text" aria-label="Setup command" value={draft.setupCommand} onChange={event => onChange({ setupCommand: event.target.value })} />
      </Field>
      <Field label="Base branch" hint={baseHint(draft, view)}>
        <input
          className="settings-input" type="text" aria-label="Base branch" placeholder={foundBase(draft, view)}
          value={draft.baseBranch} onChange={event => onChange({ baseBranch: event.target.value })}
        />
      </Field>
      <Field label="Commit style">
        <select
          className="settings-select" aria-label="Commit style" value={draft.commitStyle}
          onChange={event => onChange({ commitStyle: event.target.value as FolderDraft['commitStyle'] })}
        >
          <option value="conventional">Conventional (type(scope): subject)</option>
          <option value="free">Free</option>
        </select>
      </Field>
      <Field label="Protected paths" hint={protectedHint(builtInOf(view))}>
        <textarea className="settings-input" rows={4} aria-label="Protected paths" value={draft.protectedPaths} onChange={event => onChange({ protectedPaths: event.target.value })} />
        <BuiltInPaths paths={builtInOf(view)} />
      </Field>
      <Field label="Code graph" hint="Gives the stages of each job that run on Claude Code a graph of the code in their worktree, which they search instead of reading files at random. Stages on another provider do not use it: they read the files.">
        <label className="fx-check-field">
          <input type="checkbox" checked={draft.worktreeGraph} onChange={event => onChange({ worktreeGraph: event.target.checked })} />
          <span>Code graph of each job&apos;s worktree (uses disk space)</span>
        </label>
      </Field>
      <Check projectId={projectId} folder={folder} />
    </section>
  );
}
