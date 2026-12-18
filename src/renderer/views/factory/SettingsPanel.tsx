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
import { draftOf, folderDraftOf, settingsPatch } from './settings-draft';
import type { Draft, FolderDraft } from './settings-draft';
import { useFactoryRequest } from './use-request';

interface SettingsProps {
  projectId: string;
  projectName: string;
  settings: FactorySettings;
  /** The project's git folders (absolute paths). */
  folders: string[];
}

/** The buttons for the two typed consents, and the one that turns the factory off. */
function Consents({ projectId, projectName }: Readonly<Pick<SettingsProps, 'projectId' | 'projectName'>>): ReactElement {
  const { error, run } = useFactoryRequest();
  const turnOff = (): void => {
    if (confirmOnTarget('Turn the factory off for this project?')) void run(() => factoryApi().saveFactorySettings(projectId, { enabled: false }));
  };
  return (
    <div className="fx-consents">
      <button type="button" className="fx-btn" onClick={() => showConsentDialog({ projectId, projectName, what: 'merge' })}>Allow merging alone...</button>
      <button type="button" className="fx-btn" onClick={() => showConsentDialog({ projectId, projectName, what: 'unprotected' })}>Work without branch protection...</button>
      <button type="button" className="fx-btn fx-btn-danger" onClick={turnOff}>Turn the factory off</button>
      {error === null ? null : <div className="fx-error" role="alert">{error}</div>}
    </div>
  );
}

export function SettingsPanel({ projectId, projectName, settings, folders }: Readonly<SettingsProps>): ReactElement {
  const [saved, setSaved] = useState(() => draftOf(settings, folders));
  const [draft, setDraft] = useState(saved);
  const [done, setDone] = useState(false);
  const { error, busy, run } = useFactoryRequest();

  const change = (patch: Partial<Draft>): void => { setDone(false); setDraft(current => ({ ...current, ...patch })); };
  // A folder that came after the form was made has no draft yet: it starts from what the settings hold.
  const folderOf = (folder: string): FolderDraft => draft.folders[folder] ?? folderDraftOf(settings, folder);
  const changeFolder = (folder: string, patch: Partial<FolderDraft>): void => {
    change({ folders: { ...draft.folders, [folder]: { ...folderOf(folder), ...patch } } });
  };
  const save = async (): Promise<void> => {
    const patch = settingsPatch(saved, draft, settings);
    const ok = await run(async () => {
      const answer = await factoryApi().saveFactorySettings(projectId, patch);
      if ('settings' in answer) {
        const next = draftOf(answer.settings, folders);
        setSaved(next);
        setDraft(next);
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
      <LimitFields draft={draft} onChange={change} />
      <HoursField draft={draft} onChange={change} />
      <CostFields draft={draft} onChange={change} />
      <div className="fx-settings-actions">
        <button type="button" className="fx-btn fx-btn-primary" disabled={busy} onClick={() => { void save(); }}>Save</button>
        {done ? <span className="fx-saved" role="status">Saved</span> : null}
        {error === null ? null : <span className="fx-error" role="alert">{error}</span>}
      </div>
      <Consents projectId={projectId} projectName={projectName} />
    </div>
  );
}
