// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The settings of one git folder of the project, and the button that checks the folder can take factory jobs.
import { useState } from 'react';
import type { ReactElement } from 'react';
import type { FactoryPreflight, FolderView } from '../../../common/factory/types';
import { factoryApi } from './api';
import { Field } from './Field';
import { COMMIT_STYLE_OPTIONS, FIELD_TEXT, FORM_TEXT, NO_REMOTE_TEXT, SWITCH_TEXT, baseHint, builtInOf, builtInTitle, checkHint, foundBase, foundCheck, preflightKind, preflightLevelText, protectedHint } from '../../../../shared/src/factory-field-text';
import { LEVEL_LABELS } from '../../../../shared/src/factory-labels';
import { useFactoryRequest } from './use-request';
import type { FolderDraft } from '../../../../shared/src/factory-settings-draft';
import { present } from '../../../common/present';

interface FolderProps {
  projectId: string;
  folder: string;
  draft: FolderDraft;
  /** What the factory found in the folder: the base branch and the check command it uses when the fields are empty. */
  view: FolderView | undefined;
  onChange: (patch: Partial<FolderDraft>) => void;
}

/** One finding: a check that passed, one that failed, or (not blocking) a note that stops nothing. */
function PreflightLine({ item }: Readonly<{ item: FactoryPreflight['items'][number] }>): ReactElement {
  const kind = preflightKind(item);
  if (kind === 'ok')
    return (
      <li className="fx-ok">
        <span className="fx-pf-mark" role="img" aria-label="ok">
          ✓
        </span>{' '}
        {item.text}
      </li>
    );
  if (kind === 'note')
    return (
      <li className="fx-note-item">
        <span className="fx-pf-mark" role="img" aria-label="note">
          i
        </span>{' '}
        {item.text}
      </li>
    );
  return (
    <li className="fx-fail">
      <span className="fx-pf-mark" role="img" aria-label="failed">
        ✗
      </span>{' '}
      {item.text}
    </li>
  );
}

/** What the check found: the items with their marks, and how far jobs may go. */
function PreflightResult({ result }: Readonly<{ result: FactoryPreflight }>): ReactElement {
  return (
    <div className="fx-preflight">
      <ul className="fx-preflight-items">
        {result.items.map((item) => (
          <PreflightLine key={item.key} item={item} />
        ))}
      </ul>
      {result.local ? <div className="fx-preflight-note">{NO_REMOTE_TEXT}</div> : null}
      <div className="fx-preflight-level">{preflightLevelText(result.maxLevel, (level) => LEVEL_LABELS[level])}</div>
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
      <button
        type="button"
        className="fx-btn"
        disabled={busy}
        onClick={() => {
          void check();
        }}
      >
        {FORM_TEXT.checkFolder}
      </button>
      {error === null ? null : (
        <div className="fx-error" role="alert">
          {error}
        </div>
      )}
      {result === null ? null : <PreflightResult result={result} />}
    </div>
  );
}

/** The built-in protected paths: always on, folded, and only to read. */
function BuiltInPaths({ paths }: Readonly<{ paths: readonly string[] }>): ReactElement | null {
  if (paths.length === 0) return null;
  return (
    <details className="fx-builtin">
      <summary>{builtInTitle(paths.length)}</summary>
      <ul className="fx-builtin-list">
        {paths.map((path) => (
          <li key={path}>
            <code>{path}</code>
          </li>
        ))}
      </ul>
    </details>
  );
}

/** The switches of the review of a folder; a folder that does not say has them on. */
function ReviewSwitches({ draft, onChange }: Readonly<Pick<FolderProps, 'draft' | 'onChange'>>): ReactElement {
  return (
    <Field label={FIELD_TEXT.review.label} hint={FIELD_TEXT.review.hint}>
      <label className="fx-check-field">
        <input type="checkbox" checked={draft.leaveLockFilesOut !== false} onChange={(event) => onChange({ leaveLockFilesOut: event.target.checked })} />
        <span>{SWITCH_TEXT.leaveLockFilesOut}</span>
      </label>
      <label className="fx-check-field">
        <input type="checkbox" checked={draft.askOnTestRemoval !== false} onChange={(event) => onChange({ askOnTestRemoval: event.target.checked })} />
        <span>{SWITCH_TEXT.askOnTestRemoval}</span>
      </label>
    </Field>
  );
}

function CommitStyleField({ draft, onChange }: Readonly<Pick<FolderProps, 'draft' | 'onChange'>>): ReactElement {
  return (
    <Field label={FIELD_TEXT.commitStyle.label}>
      <select
        className="settings-select"
        aria-label="Commit style"
        value={draft.commitStyle}
        onChange={(event) =>
          onChange({
            commitStyle: present(
              COMMIT_STYLE_OPTIONS.find((option) => option.value === event.target.value),
              'commit style',
            ).value,
          })
        }
      >
        {COMMIT_STYLE_OPTIONS.map(({ value, label }) => (
          <option key={value} value={value}>
            {label}
          </option>
        ))}
      </select>
    </Field>
  );
}

export function FolderSection({ projectId, folder, draft, view, onChange }: Readonly<FolderProps>): ReactElement {
  return (
    <section className="fx-folder">
      <h4 className="fx-folder-path">{folder}</h4>
      <Field label={FIELD_TEXT.checkCommand.label} hint={checkHint(draft, view)}>
        <input className="settings-input" type="text" aria-label="Check command" placeholder={foundCheck(draft, view)} value={draft.checkCommand} onChange={(event) => onChange({ checkCommand: event.target.value })} />
      </Field>
      <Field label={FIELD_TEXT.setupCommand.label} hint={FIELD_TEXT.setupCommand.hint}>
        <input className="settings-input" type="text" aria-label="Setup command" value={draft.setupCommand} onChange={(event) => onChange({ setupCommand: event.target.value })} />
      </Field>
      <Field label={FIELD_TEXT.screenshotCommand.label} hint={FIELD_TEXT.screenshotCommand.hint}>
        <input className="settings-input" type="text" aria-label="Screenshot command" value={draft.screenshotCommand ?? ''} onChange={(event) => onChange({ screenshotCommand: event.target.value })} />
      </Field>
      <Field label={FIELD_TEXT.baseBranch.label} hint={baseHint(draft, view)}>
        <input className="settings-input" type="text" aria-label="Base branch" placeholder={foundBase(draft, view)} value={draft.baseBranch} onChange={(event) => onChange({ baseBranch: event.target.value })} />
      </Field>
      <CommitStyleField draft={draft} onChange={onChange} />
      <Field label={FIELD_TEXT.protectedPaths.label} hint={protectedHint(builtInOf(view))}>
        <textarea className="settings-input" rows={4} aria-label="Protected paths" value={draft.protectedPaths} onChange={(event) => onChange({ protectedPaths: event.target.value })} />
        <BuiltInPaths paths={builtInOf(view)} />
      </Field>
      <Field label={FIELD_TEXT.worktreeGraph.label} hint={FIELD_TEXT.worktreeGraph.hint}>
        <label className="fx-check-field">
          <input type="checkbox" checked={draft.worktreeGraph} onChange={(event) => onChange({ worktreeGraph: event.target.checked })} />
          <span>{SWITCH_TEXT.worktreeGraph}</span>
        </label>
      </Field>
      <ReviewSwitches draft={draft} onChange={onChange} />
      <Check projectId={projectId} folder={folder} />
    </section>
  );
}
