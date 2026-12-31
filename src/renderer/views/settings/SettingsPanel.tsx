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
import { createRoot } from 'react-dom/client';
import { flushSync } from 'react-dom';
import { SettingsForm } from './SettingsForm';
import { KnowledgeStore, ImproverStore } from './sections';
import { FieldState } from './field-state';
import { LicensesStore } from './LicensesDialog';
import { bindPanel, createChangeFollower } from './behaviour';
import type { FormData, Harness, Settings, ShellProfile } from './SettingsForm';
import { noteScreen } from '../../app/nav/note-screen';
import { hideAgentViewer, restoreAgentViewer } from '../../app/shell/agent-viewer';
import { openSessions } from '../../app/shell/state';
import { shortProjectPath } from '../../ui/utils';
import { reopenCoveredOverview } from '../overview/overview';
import { hideProjectChrome } from '../project-page/routing';
import { withReveal } from '../sidebar/reveal';
import { REPOSITORY_URL } from '../../../common/repository';
import { present } from '../../../common/present';
import { isRecord } from '../../../common/unknown-values';
import { headScriptValue } from '../../theme/paint';

/** A change of the global settings made elsewhere. */
type SettingsChange = { settings?: Settings | null; changed?: string[] | null };
type PanelApi = {
  getSetting(key: string): Promise<unknown>;
  getEffectiveSettings(scope: null): Promise<Settings | null>;
  getHarnesses(): Promise<Harness[]>;
  getShellProfiles(): Promise<ShellProfile[]>;
  onGlobalSettingsChanged?: (cb: (event: SettingsChange) => void) => () => void;
  onKnowledgeChanged?: (cb: (event?: { reason?: string }) => void) => () => void;
  licenseDocuments?: { onShow(listener: () => void): unknown };
};
const api = (): PanelApi | undefined => window.api;
const bridge = (): PanelApi => present(api(), 'window.api');
/** The settings stored under `key`; none when nothing is, or what is there holds no fields. */
const settingsAt = async (key: string): Promise<Settings> => {
  const saved = await bridge().getSetting(key);
  return isRecord(saved) ? saved : {};
};
const pageElement = (id: string): HTMLElement => present(document.getElementById(id), `#${id}`);

/** What one open of the page is drawn and bound with. */
type Page = Readonly<{ data: FormData; settingsKey: string; projectPath: string | undefined; shortName: string; superseded: () => boolean }>;

/** The viewer titled for what it shows, in place of whatever the main area showed. */
function showViewer(scope: string, shortName: string, projectPath: string | undefined): void {
  const isProject = scope === 'project';
  pageElement('settings-viewer-title').textContent = (isProject ? 'Folder Settings — ' : 'Global Settings — ') + shortName;
  hideProjectChrome();
  for (const id of ['placeholder', 'terminal-area', 'plan-viewer', 'stats-viewer', 'memory-viewer', 'jsonl-viewer', 'process-viewer']) {
    pageElement(id).style.display = 'none';
  }
  hideAgentViewer();
  const viewer = pageElement('settings-viewer');
  viewer.dataset.scope = scope;
  viewer.dataset.projectPath = isProject ? present(projectPath, 'folder of the settings') : '';
  viewer.style.display = 'flex';
  noteScreen();
}

/** The page: opened, closed, and drawn into #settings-viewer-body by a root of its own. */
export class SettingsController {
  private openToken = 0;
  readonly changes = createChangeFollower<SettingsChange>((cb) => api()?.onGlobalSettingsChanged?.(cb) ?? (() => {}));
  readonly knowledgeChanges = createChangeFollower<{ reason?: string } | undefined>((cb) => api()?.onKnowledgeChanged?.(cb) ?? (() => {}));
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
    const viewer = pageElement('settings-viewer');
    viewer.style.display = 'none';
    if (reopenCoveredOverview() || restoreAgentViewer()) return;
    const terminalArea = pageElement('terminal-area');
    const terminalHeader = pageElement('terminal-header');
    const placeholder = pageElement('placeholder');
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
    // nosemgrep: ajinabraham.njsscan.crypto.timing_attack_node.node_timing_attack -- a count of the times the panel was opened, which is no secret
    const superseded = () => token !== this.openToken;
    this.changes.stop();
    this.knowledgeChanges.stop();
    const isProject = scope === 'project';
    const settingsKey = isProject ? 'project:' + projectPath : 'global';
    const current = await settingsAt(settingsKey);
    const globalSettings = isProject ? await settingsAt('global') : {};
    const appDefaults =
      (await bridge()
        .getEffectiveSettings(null)
        .catch(() => null)) || {};
    if (superseded()) return;

    const shortName = isProject ? shortProjectPath(projectPath) : 'Global';
    showViewer(scope, shortName, projectPath);
    const harnesses = isProject
      ? []
      : await bridge()
          .getHarnesses()
          .catch((): Harness[] => []);
    let shellProfiles: ShellProfile[] = [];
    try {
      shellProfiles = await bridge().getShellProfiles();
    } catch {
      /* none */
    }
    if (superseded()) return;

    const data: FormData = { isProject, current, globalSettings, appDefaults, harnesses, shellProfiles, accent: headScriptValue<FormData['accent']>('AccentColor') || null };
    this.draw(token, { data, settingsKey, projectPath, shortName, superseded });
  };

  /** Draws the page over the one before and gives it its behaviour. */
  private draw(token: number, page: Page): void {
    const { data } = page;
    const stores = { knowledge: new KnowledgeStore(), improver: new ImproverStore() };
    const fields = new FieldState();
    // Drawn now, all of it, as the legacy innerHTML: the behaviour then works on it.
    this.cleanup?.();
    this.root?.unmount();
    this.body.replaceChildren();
    const root = createRoot(this.body);
    this.root = root;
    flushSync(() => {
      root.render(<SettingsForm key={token} data={data} repositoryUrl={REPOSITORY_URL} stores={stores} fields={fields} />);
    });
    this.cleanup = bindPanel({
      ...page,
      body: this.body,
      stores,
      fields,
      changes: this.changes,
      knowledgeChanges: this.knowledgeChanges,
      close: this.closeSettingsViewer,
      openLicenses: this.licenses.open,
      repositoryUrl: REPOSITORY_URL,
    });
  }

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
  const made = new SettingsController(pageElement('settings-viewer-body'));
  api()?.licenseDocuments?.onShow(made.licenses.open);
  const fns: SettingsFunctions = { openSettingsViewer: made.openSettingsViewer, closeSettingsViewer: made.closeSettingsViewer, openLicensesDialog: made.licenses.open };
  mainSettings = { ...fns, openSettingsViewer: withReveal('openSettingsViewer', fns.openSettingsViewer) };
  return made;
}
