// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Settings page in React: the Global Settings, in tabs, and a folder's own
// settings (settings-panel.js). SettingsIsland draws the form (SettingsForm.tsx)
// in #settings-viewer-body at each open, then gives it settings-panel.js's
// behaviour (behaviour.ts): each setting saved as it changes, "Saved" or why
// not beside it, the theme, accent and fonts shown at once, changes made
// elsewhere followed. It publishes openSettingsViewer, closeSettingsViewer and
// openLicensesDialog (settingsMain() gives them to the page). Its goldens
// (testing/golden/r5/__goldens__/settings-*.json) pin it.
import * as React from 'react';
import { createRoot } from 'react-dom/client';
import { flushSync } from 'react-dom';
import { SettingsForm } from './SettingsForm';
import { KnowledgeStore, ImproverStore } from './sections';
import { FieldState } from './field-state';
import { LicensesStore, LicensesDialog } from './LicensesDialog';
import { bindPanel, createChangeFollower } from './behaviour';
import type { FormData, Harness, Settings, ShellProfile } from './SettingsForm';
import { noteScreen } from '../../app/nav/nav-back';
import { openSessions } from '../../app/shell/state';
import { shortProjectPath } from '../../ui/utils';
import { reopenCoveredOverview } from '../overview/overview';
import { hideProjectChrome } from '../project-page/routing';
import { withReveal } from '../sidebar/reveal';

const AXIBOARD_REPOSITORY_URL = 'https://github.com/Axiumine/axiboard';

type PanelApi = {
  getSetting(key: string): Promise<Settings | null>;
  getEffectiveSettings(scope: null): Promise<Settings | null>;
  getHarnesses(): Promise<Harness[]>;
  getShellProfiles(): Promise<ShellProfile[]>;
  onGlobalSettingsChanged?: (cb: (event: { settings?: Settings; changed?: string[] }) => void) => () => void;
  onKnowledgeChanged?: (cb: (event: { reason?: string }) => void) => () => void;
  licenseDocuments?: { onShow(listener: () => void): unknown };
};
const api = (): PanelApi | undefined => (window as unknown as { api?: PanelApi }).api;

/** theme-boot's accent (the head script's window.AccentColor). */
type Globals = { AccentColor?: FormData['accent'] };
const g = (): Globals => window as unknown as Globals;

/** The page: opened, closed, and drawn into #settings-viewer-body by a root of its own. */
export class SettingsController {
  private openToken = 0;
  readonly changes = createChangeFollower<{ settings?: Settings; changed?: string[] }>(cb => (api()?.onGlobalSettingsChanged ? api()!.onGlobalSettingsChanged!(cb) : () => {}));
  readonly knowledgeChanges = createChangeFollower<{ reason?: string }>(cb => (api()?.onKnowledgeChanged ? api()!.onKnowledgeChanged!(cb) : () => {}));
  readonly licenses = new LicensesStore();
  private root: ReturnType<typeof createRoot> | null = null;
  private cleanup: (() => void) | null = null;

  private readonly body: HTMLElement;

  constructor(body: HTMLElement) {
    this.body = body;
  }

  closeSettingsViewer = (): void => {
    this.openToken++;
    this.changes.stop();
    this.knowledgeChanges.stop();
    const viewer = document.getElementById('settings-viewer')!;
    viewer.style.display = 'none';
    if (reopenCoveredOverview()) return;
    const terminalArea = document.getElementById('terminal-area')!;
    const terminalHeader = document.getElementById('terminal-header')!;
    const placeholder = document.getElementById('placeholder')!;
    const gridViewActive = localStorage.getItem('gridViewActive') === '1';
    const activeSessionId = sessionStorage.getItem('activeSessionId') || null;
    if (activeSessionId && openSessions.has(activeSessionId)) {
      terminalArea.style.display = '';
      terminalHeader.style.display = '';
    } else if (gridViewActive) {
      terminalArea.style.display = '';
    } else {
      placeholder.style.display = '';
    }
  };

  openSettingsViewer = async (scope: string, projectPath?: string): Promise<void> => {
    const token = ++this.openToken;
    const superseded = () => token !== this.openToken;
    this.changes.stop();
    this.knowledgeChanges.stop();
    const isProject = scope === 'project';
    const settingsKey = isProject ? 'project:' + projectPath : 'global';
    const current = (await api()!.getSetting(settingsKey)) || {};
    const globalSettings = isProject ? ((await api()!.getSetting('global')) || {}) : {};
    const appDefaults = (await api()!.getEffectiveSettings(null).catch(() => null)) || {};
    if (superseded()) return;

    const shortName = isProject ? shortProjectPath(projectPath!) : 'Global';
    document.getElementById('settings-viewer-title')!.textContent = (isProject ? 'Folder Settings — ' : 'Global Settings — ') + shortName;
    hideProjectChrome();
    for (const id of ['placeholder', 'terminal-area', 'plan-viewer', 'stats-viewer', 'memory-viewer', 'jsonl-viewer', 'process-viewer']) {
      document.getElementById(id)!.style.display = 'none';
    }
    const viewer = document.getElementById('settings-viewer')!;
    viewer.dataset.scope = scope;
    viewer.dataset.projectPath = isProject ? projectPath! : '';
    viewer.style.display = 'flex';
    noteScreen();

    const harnesses = isProject ? [] : await api()!.getHarnesses().catch(() => [] as Harness[]);
    let shellProfiles: ShellProfile[] = [];
    try { shellProfiles = await api()!.getShellProfiles(); } catch { /* none */ }
    if (superseded()) return;

    const data: FormData = { isProject, current, globalSettings, appDefaults, harnesses, shellProfiles, accent: g().AccentColor || null };
    const stores = { knowledge: new KnowledgeStore(), improver: new ImproverStore() };
    const fields = new FieldState();
    // Drawn now, all of it, as the legacy innerHTML: the behaviour then works on it.
    this.cleanup?.();
    this.root?.unmount();
    this.body.replaceChildren();
    this.root = createRoot(this.body);
    flushSync(() => {
      this.root!.render(<SettingsForm key={token} data={data} repositoryUrl={AXIBOARD_REPOSITORY_URL} stores={stores} fields={fields} />);
    });
    this.cleanup = bindPanel({
      body: this.body, data, settingsKey, projectPath, shortName, stores, fields,
      superseded, changes: this.changes, knowledgeChanges: this.knowledgeChanges,
      close: this.closeSettingsViewer, openLicenses: this.licenses.open, repositoryUrl: AXIBOARD_REPOSITORY_URL,
    });
  };

  dispose(): void {
    this.cleanup?.();
    this.root?.unmount();
    this.root = null;
  }
}

export type SettingsFunctions = {
  openSettingsViewer: SettingsController['openSettingsViewer'];
  closeSettingsViewer: () => void;
  openLicensesDialog: () => Promise<void>;
};

/**
 * The Settings page set up on the page: its controller, Licenses… of the app
 * menu, and openSettingsViewer, closeSettingsViewer and openLicensesDialog,
 * which the app shell, nav-back.ts, the sidebar and the overview's groups call
 * (settingsMain()).
 */
let mainSettings: SettingsFunctions | null = null;

/**
 * The main window's Settings functions (as published: openSettingsViewer with
 * the sidebar's reveal), or null before setupSettings ran.
 */
export function settingsMain(): SettingsFunctions | null {
  return mainSettings;
}

export function setupSettings(): SettingsController {
  const made = new SettingsController(document.getElementById('settings-viewer-body')!);
  api()?.licenseDocuments?.onShow(made.licenses.open);
  const fns: SettingsFunctions = { openSettingsViewer: made.openSettingsViewer, closeSettingsViewer: made.closeSettingsViewer, openLicensesDialog: made.licenses.open };
  mainSettings = { ...fns, openSettingsViewer: withReveal('openSettingsViewer', fns.openSettingsViewer) };
  return made;
}
