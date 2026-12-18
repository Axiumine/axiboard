// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The factory's settings for a project: its folders, issues, limits, models and budgets, the two typed
// consents, and the switch that turns the factory off.
import { useState } from 'react';
import type { ReactElement } from 'react';
import type { FactorySettings } from '../../../common/factory/types';
import { confirmOnTarget } from '../../ui/overlay-target';
import { factoryApi } from './api';
import { showConsentDialog } from './ConsentDialog';
import { FolderSection } from './FolderSection';
import { CostFields, HoursField, LimitFields, WhereFields } from './SettingsFields';
import { draftOf, folderBlock, rebase, settingsPatch } from './settings-draft';
import type { Draft, FolderDraft, Form } from './settings-draft';
import { useTabState } from './tab-state';
import { useFactoryRequest } from './use-request';

interface SettingsProps {
  projectId: string;
  projectName: string;
  settings: FactorySettings;
  /** The project's git folders (absolute paths). */
  folders: string[];
  /** Jobs of the project merged so far: several jobs at once wait for 10. */
  mergedCount: number;
}

type Consent = 'merge' | 'unprotected' | 'autopilot';

interface ConsentRow {
  what: Consent;
  /** When the user agreed, or undefined. */
  given: (settings: FactorySettings) => string | undefined;
  /** The button that asks for the consent; the autopilot's is its switch. */
  allow: string | null;
  revoke: string;
}

const CONSENT_ROWS: readonly ConsentRow[] = [
  { what: 'merge', given: settings => settings.mergeConsentAt, allow: 'Allow merging alone...', revoke: 'Revoke merging alone' },
  { what: 'unprotected', given: settings => settings.unprotectedConsentAt, allow: 'Work without branch protection...', revoke: 'Revoke working without branch protection' },
  { what: 'autopilot', given: settings => settings.autopilotConsentAt, allow: null, revoke: 'Revoke the autopilot consent' },
];

/** What each typed consent offers (to give it, or to take it back), and the switch that turns the factory off. */
function Consents({ projectId, projectName, settings }: Readonly<Pick<SettingsProps, 'projectId' | 'projectName' | 'settings'>>): ReactElement {
  const { error, run } = useFactoryRequest();
  const revoke = (what: 'enable' | Consent): void => { void run(() => factoryApi().factoryAction(projectId, { op: 'revoke', what })); };
  const turnOff = (): void => {
    if (confirmOnTarget('Turn the factory off for this project?')) revoke('enable');
  };
  return (
    <div className="fx-consents">
      {CONSENT_ROWS.map(({ what, given, allow, revoke: revokeLabel }) => {
        if (given(settings)) return <button key={what} type="button" className="fx-btn" onClick={() => revoke(what)}>{revokeLabel}</button>;
        return allow === null ? null : <button key={what} type="button" className="fx-btn" onClick={() => showConsentDialog({ projectId, projectName, what })}>{allow}</button>;
      })}
      <button type="button" className="fx-btn fx-btn-danger" onClick={turnOff}>Turn the factory off</button>
      {error === null ? null : <div className="fx-error" role="alert">{error}</div>}
    </div>
  );
}

export function SettingsPanel({ projectId, projectName, settings, folders, mergedCount }: Readonly<SettingsProps>): ReactElement {
  // The form outlives the tab's root, and follows the stored settings for what the user did not touch.
  const [held, setHeld] = useTabState<Form | null>(projectId, 'settings-form', null);
  const fresh = draftOf(settings, folders);
  const { saved, draft } = held === null ? { saved: fresh, draft: fresh } : rebase(held, fresh);
  const [done, setDone] = useState(false);
  const { error, busy, run } = useFactoryRequest();

  const change = (patch: Partial<Draft>): void => {
    setDone(false);
    setHeld({ saved, draft: { ...draft, ...patch } });
  };
  const folderOf = (folder: string): FolderDraft => folderBlock(draft, settings, folder);
  const changeFolder = (folder: string, patch: Partial<FolderDraft>): void => {
    change({ folders: { ...draft.folders, [folder]: { ...folderOf(folder), ...patch } } });
  };
  const save = async (): Promise<void> => {
    const patch = settingsPatch(saved, draft, settings);
    const ok = await run(async () => {
      const answer = await factoryApi().saveFactorySettings(projectId, patch);
      if ('settings' in answer) {
        const next = draftOf(answer.settings, folders);
        setHeld({ saved: next, draft: next });
      }
      return answer;
    });
    setDone(ok);
  };

  return (
    <div className="fx-settings">
      <WhereFields draft={draft} onChange={change} folders={folders} />
      {folders.map(folder => (
        <FolderSection key={folder} projectId={projectId} folder={folder} draft={folderOf(folder)} onChange={patch => changeFolder(folder, patch)} />
      ))}
      <LimitFields draft={draft} onChange={change} mergedCount={mergedCount} />
      <HoursField draft={draft} onChange={change} />
      <CostFields draft={draft} onChange={change} />
      <div className="fx-settings-actions">
        <button type="button" className="fx-btn fx-btn-primary" disabled={busy} onClick={() => { void save(); }}>Save</button>
        {done ? <span className="fx-saved" role="status">Saved</span> : null}
        {error === null ? null : <span className="fx-error" role="alert">{error}</span>}
      </div>
      <Consents projectId={projectId} projectName={projectName} settings={settings} />
    </div>
  );
}
