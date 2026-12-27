// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The factory's settings for a project: its folders, issues, limits, models and budgets, the typed
// consents, and the switch that turns the factory off. The level of autonomy is in the run bar, not here.
import { useState } from 'react';
import type { ReactElement } from 'react';
import type { FactorySettings, FactoryState, FolderView, ProviderStatus } from '../../../common/factory/types';
import { confirmOnTarget } from '../../ui/overlay-target';
import { factoryApi } from './api';
import { showConsentDialog } from './ConsentDialog';
import { FolderSection } from './FolderSection';
import { ProviderSection } from './ProviderSection';
import { CostFields, HoursField, LimitFields, ViewField, WhereFields } from './SettingsFields';
import { CONSENT_ROW_TEXT, TURN_OFF_TEXT } from '../../../../shared/src/factory-consent-text';
import { blankNote } from '../../../../shared/src/factory-field-text';
import { adjustedFields, adjustedNote } from '../../../../shared/src/factory-settings-adjusted';
import { blankFields, draftOf, folderBlock, rebase, settingsPatch } from '../../../../shared/src/factory-settings-draft';
import type { Draft, FolderDraft, Form } from '../../../../shared/src/factory-settings-draft';
import { useTabState } from './tab-state';
import { useFactoryRequest } from './use-request';

interface SettingsProps {
  projectId: string;
  projectName: string;
  settings: FactorySettings;
  /** The project's git folders (absolute paths). */
  folders: string[];
  /** The folder a job works on when its item names none, as the engine found it (null: none). */
  defaultFolder?: string | null;
  /** What the engine found in each folder: its base branch and check command. */
  folderViews?: readonly FolderView[];
  /** What this computer has of Codex and OpenCode (state.providers); undefined until the engine says. */
  // eslint-disable-next-line sonarjs/no-redundant-optional -- exactOptionalPropertyTypes: the tab passes state.providers, which may be undefined
  providers?: ProviderStatus | undefined;
  /** What the quota of Codex and OpenCode reads (state.providerQuota), for the providers section. */
  // eslint-disable-next-line sonarjs/no-redundant-optional -- exactOptionalPropertyTypes: the tab passes state.providerQuota, which may be undefined
  providerQuota?: FactoryState['providerQuota'] | undefined;
}

type Consent = 'merge' | 'unprotected' | 'autopilot';

/** When the user agreed to each consent, or undefined. */
const GIVEN: Readonly<Record<Consent, (settings: FactorySettings) => string | undefined>> = {
  merge: (settings) => settings.mergeConsentAt,
  unprotected: (settings) => settings.unprotectedConsentAt,
  autopilot: (settings) => settings.autopilotConsentAt,
};

/** What each typed consent offers (to give it, or to take it back), and the switch that turns the factory off. */
function Consents({ projectId, projectName, settings }: Readonly<Pick<SettingsProps, 'projectId' | 'projectName' | 'settings'>>): ReactElement {
  const { error, run } = useFactoryRequest();
  const revoke = (what: 'enable' | Consent): void => {
    void run(() => factoryApi().factoryAction(projectId, { op: 'revoke', what }));
  };
  const turnOff = (): void => {
    if (confirmOnTarget(TURN_OFF_TEXT.question)) revoke('enable');
  };
  return (
    <div className="fx-consents">
      {CONSENT_ROW_TEXT.map(({ what, allow, revoke: revokeLabel }) => {
        if (GIVEN[what](settings))
          return (
            <button key={what} type="button" className="fx-btn" onClick={() => revoke(what)}>
              {revokeLabel}
            </button>
          );
        return allow === null ? null : (
          <button key={what} type="button" className="fx-btn" onClick={() => showConsentDialog({ projectId, projectName, what })}>
            {allow}
          </button>
        );
      })}
      <button type="button" className="fx-btn fx-btn-danger" onClick={turnOff}>
        {TURN_OFF_TEXT.button}
      </button>
      {error === null ? null : (
        <div className="fx-error" role="alert">
          {error}
        </div>
      )}
    </div>
  );
}

/** What a save did besides saving: the blank fields it left as they were and the numbers it fitted to the limits. */
interface SaveResult {
  left: readonly string[];
  adjusted: readonly string[];
}

function SaveActions({ busy, result, error, onSave }: Readonly<{ busy: boolean; result: SaveResult | null; error: string | null; onSave: () => void }>): ReactElement {
  return (
    <div className="fx-settings-actions">
      <button type="button" className="fx-btn fx-btn-primary" disabled={busy} onClick={onSave}>
        Save
      </button>
      {result === null ? null : (
        <span className="fx-saved" role="status">
          Saved
        </span>
      )}
      {result === null || result.adjusted.length === 0 ? null : (
        <span className="fx-hint" role="status">
          {adjustedNote(result.adjusted)}
        </span>
      )}
      {result === null || result.left.length === 0 ? null : (
        <span className="fx-hint" role="status">
          {blankNote(result.left)}
        </span>
      )}
      {error === null ? null : (
        <span className="fx-error" role="alert">
          {error}
        </span>
      )}
    </div>
  );
}

interface SettingsForm {
  draft: Draft;
  /** After a save: what it left as it was and what it fitted to the limits; null before one, and after the next change. */
  result: SaveResult | null;
  error: string | null;
  busy: boolean;
  change: (patch: Partial<Draft>) => void;
  viewOf: (folder: string) => FolderView | undefined;
  folderOf: (folder: string) => FolderDraft;
  changeFolder: (folder: string, patch: Partial<FolderDraft>) => void;
  save: () => Promise<void>;
}

type FormSource = Readonly<Pick<SettingsProps, 'projectId' | 'settings' | 'folders'> & { folderViews: readonly FolderView[] }>;

/** The settings as the user is changing them, and their save. */
function useSettingsForm({ projectId, settings, folders, folderViews }: FormSource): SettingsForm {
  // The form outlives the tab's root, and follows the stored settings for what the user did not touch.
  const [held, setHeld] = useTabState<Form | null>(projectId, 'settings-form', null);
  const fresh = draftOf(settings, folders, folderViews);
  const { saved, draft } = held === null ? { saved: fresh, draft: fresh } : rebase(held, fresh);
  const [result, setResult] = useState<SaveResult | null>(null);
  const { error, busy, run } = useFactoryRequest();

  const change = (patch: Partial<Draft>): void => {
    setResult(null);
    setHeld({ saved, draft: { ...draft, ...patch } });
  };
  const viewOf = (folder: string): FolderView | undefined => folderViews.find((view) => view.path === folder);
  const folderOf = (folder: string): FolderDraft => folderBlock(draft, settings, folder, viewOf(folder));
  const changeFolder = (folder: string, patch: Partial<FolderDraft>): void => {
    change({ folders: { ...draft.folders, [folder]: { ...folderOf(folder), ...patch } } });
  };
  const save = async (): Promise<void> => {
    const patch = settingsPatch(saved, draft, settings);
    const left = blankFields(draft);
    let adjusted: string[] = [];
    const ok = await run(async () => {
      const answer = await factoryApi().saveFactorySettings(projectId, patch);
      if ('settings' in answer) {
        const next = draftOf(answer.settings, folders, folderViews);
        setHeld({ saved: next, draft: next });
        adjusted = adjustedFields(patch, answer.settings, settings);
      }
      return answer;
    });
    setResult(ok ? { left, adjusted } : null);
  };

  return { draft, result, error, busy, change, viewOf, folderOf, changeFolder, save };
}

export function SettingsPanel({ projectId, projectName, settings, folders, defaultFolder = null, folderViews = [], providers, providerQuota }: Readonly<SettingsProps>): ReactElement {
  const { draft, result, error, busy, change, viewOf, folderOf, changeFolder, save } = useSettingsForm({ projectId, settings, folders, folderViews });

  return (
    <div className="fx-settings">
      <WhereFields draft={draft} onChange={change} folders={folders} automatic={settings.defaultFolder === undefined ? defaultFolder : null} />
      {folders.map((folder) => (
        <FolderSection key={folder} projectId={projectId} folder={folder} draft={folderOf(folder)} view={viewOf(folder)} onChange={(patch) => changeFolder(folder, patch)} />
      ))}
      <LimitFields draft={draft} onChange={change} />
      <HoursField draft={draft} onChange={change} />
      <ViewField draft={draft} onChange={change} />
      <ProviderSection projectId={projectId} projectName={projectName} settings={settings} providers={providers} quota={providerQuota} />
      <CostFields draft={draft} onChange={change} settings={settings} providers={providers} />
      <SaveActions
        busy={busy}
        result={result}
        error={error}
        onSave={() => {
          void save();
        }}
      />
      <Consents projectId={projectId} projectName={projectName} settings={settings} />
    </div>
  );
}
