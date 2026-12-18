// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The settings of one git folder of the project, and the button that checks the folder can take factory jobs.
import { useState } from 'react';
import type { ReactElement } from 'react';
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

export function FolderSection({ projectId, folder, draft, onChange }: Readonly<FolderProps>): ReactElement {
  return (
    <section className="fx-folder">
      <h4 className="fx-folder-path">{folder}</h4>
      <Field label="Check command" hint="Tests, lint, typecheck, build. Run in the job's worktree: exit 0 passes.">
        <input className="settings-input" type="text" aria-label="Check command" value={draft.checkCommand} onChange={event => onChange({ checkCommand: event.target.value })} />
      </Field>
      <Field label="Setup command" hint="Run once in a new worktree, before anything else (npm ci).">
        <input className="settings-input" type="text" aria-label="Setup command" value={draft.setupCommand} onChange={event => onChange({ setupCommand: event.target.value })} />
      </Field>
      <Field label="Base branch">
        <input className="settings-input" type="text" aria-label="Base branch" value={draft.baseBranch} onChange={event => onChange({ baseBranch: event.target.value })} />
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
      <Field label="Protected paths" hint="One per line. Added to the built-in list, which always applies. A job may not change them.">
        <textarea className="settings-input" rows={4} aria-label="Protected paths" value={draft.protectedPaths} onChange={event => onChange({ protectedPaths: event.target.value })} />
      </Field>
      <Check projectId={projectId} folder={folder} />
    </section>
  );
}
