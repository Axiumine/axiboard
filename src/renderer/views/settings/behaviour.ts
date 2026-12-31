// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the Settings page does once drawn (settings-panel.js after its
// innerHTML): each setting saved as it changes (behaviour-save.ts); the theme,
// accent and fonts shown at once; the tabs; changes made elsewhere followed;
// the buttons; and the sections that draw themselves started in the legacy
// order.
import { confirmOnTarget } from '../../ui/overlay-target';
import { activeElementInPage } from '../sidebar/owner-document';
import { bindSettingsSearch } from './search';
import { accentShown, valuesOf } from './SettingsForm';
import { bindSaving } from './behaviour-save';
import { bindTabs, hideTabIfEmpty } from './behaviour-tabs';
import type { Control, PanelControls } from './behaviour-save';
import type { FormData, Settings } from './SettingsForm';
import type { SectionStores } from './sections';
import type { FieldState } from './field-state';
import { loadProjects } from '../../app/shell/projects';
import { buildDonateBox } from '../donate/island';
import { unmountIsland } from '../../app/mount';
import type { TerminalEngineAnswer } from '../../../common/ipc/settings-answers';
import { present } from '../../../common/present';
import { headScriptValue } from '../../theme/paint';

/** The control of each setting the panel draws. */
export const CONTROL_IDS: Record<string, string> = {
  disabledHarnesses: 'sv-harness-toggle',
  permissionMode: 'sv-perm-mode',
  worktree: 'sv-worktree',
  worktreeName: 'sv-worktree-name',
  chrome: 'sv-chrome',
  addDirs: 'sv-add-dirs',
  codexSandbox: 'sv-codex-sandbox',
  codexApproval: 'sv-codex-approval',
  codexModel: 'sv-codex-model',
  preLaunchCmd: 'sv-pre-launch',
  appTheme: 'sv-app-theme',
  accentColor: 'sv-accent-color',
  uiFont: 'sv-ui-font',
  codeFont: 'sv-code-font',
  shellProfile: 'sv-shell-profile',
  visibleSessionCount: 'sv-visible-count',
  sessionMaxAgeDays: 'sv-max-age',
  sidebarMessageCount: 'sv-sidebar-message-count',
  navBackDepth: 'sv-nav-back-depth',
  terminalEngine: 'sv-terminal-engine',
  projectsRoot: 'sv-projects-root',
  mcpEmulation: 'sv-mcp-emulation',
  ideBasePort: 'sv-ide-base-port',
  desktopNotifications: 'sv-desktop-notifications',
  notifyAttention: 'sv-notify-attention',
  notifyFinished: 'sv-notify-finished',
  notifyQuietMinutes: 'sv-notify-quiet-minutes',
  notifyAgents: 'sv-notify-agents',
  agentTextComputer: 'sv-agent-text-computer',
  agentTextPhone: 'sv-agent-text-phone',
  notificationsNumber: 'sv-notifications-number',
  notificationsArchiveDays: 'sv-notifications-archive-days',
  notificationsDeleteDays: 'sv-notifications-delete-days',
  showContextUsage: 'sv-show-context-usage',
  quietSessions: 'sv-quiet-sessions',
  sessionPullRequests: 'sv-session-pull-requests',
  sessionLater: 'sv-session-later',
  skillUsage: 'sv-skill-usage',
  scheduleConditions: 'sv-schedule-conditions',
  scheduleTemplates: 'sv-schedule-templates',
  offerOtherCli: 'sv-offer-other-cli',
  chatAttachments: 'sv-chat-attachments',
  commandSuggestions: 'sv-command-suggestions',
  promptNavigation: 'sv-prompt-navigation',
  questionCards: 'sv-question-cards',
  chatSyntaxHighlighting: 'sv-chat-syntax-highlighting',
  overlappingPulls: 'sv-overlapping-pulls',
  warnAgentSetup: 'sv-warn-agent-setup',
  showOpenQuestions: 'sv-show-open-questions',
  agentsSeeScreen: 'sv-agents-see-screen',
  axiboardUsesScreen: 'sv-axiboard-uses-screen',
  agentSessions: 'sv-agent-sessions',
  agentSessionsMaxChildren: 'sv-agent-sessions-max-children',
  agentSessionsMaxDepth: 'sv-agent-sessions-max-depth',
  agentSessionsMaxRunning: 'sv-agent-sessions-max-running',
  agentSessionsQuotaPercent: 'sv-agent-sessions-quota',
  agentSessionsRead: 'sv-agent-sessions-read',
  agentSessionsGuard: 'sv-agent-sessions-guard',
  agentSessionsForbid: 'sv-agent-sessions-forbid',
};

type Follower<E> = { follow(onChange: (event: E) => void, isLive: () => boolean): void; stop(): void };

/**
 * One listener for the page on screen: a new page replaces the listener of
 * the one before, and a listener whose page is gone removes only itself.
 */
export function createChangeFollower<E>(subscribe: (cb: (event: E) => void) => () => void): Follower<E> {
  let current: (() => void) | null = null;
  function stop() {
    const off = current;
    current = null;
    if (off) off();
  }
  function follow(onChange: (event: E) => void, isLive: () => boolean) {
    stop();
    const off = subscribe((event) => {
      if (isLive()) {
        onChange(event);
        return;
      }
      off();
      if (current === off) current = null;
    });
    current = off;
  }
  return { follow, stop };
}

type Accent = { DEFAULT: string; normalize(c: unknown): string; apply(c: unknown): string };
/** The preload's calls the page makes; an older preload has no getTerminalEngine. */
type PageApi = {
  listTemplates(): Promise<{ dir?: string } | null>;
  openPath(path: string): void;
  getTerminalEngine?: () => Promise<TerminalEngineAnswer | null>;
  openExternal(url: string): void;
  removeProject(path: string): Promise<unknown>;
};
const api = (): PageApi => window.api;
/** The head script's theme objects (theme-boot.js). */
const accentColor = (): Accent | undefined => headScriptValue('AccentColor');
const accent = (): Accent => present(accentColor(), 'accent colour');
const appTheme = (): { apply(id: unknown): void } | undefined => headScriptValue('AppTheme');
const appFont = (): { apply(key: string, value: unknown): void } | undefined => headScriptValue('AppFont');

type Ctx = {
  body: HTMLElement;
  data: FormData;
  settingsKey: string;
  projectPath: string | undefined;
  shortName: string;
  stores: SectionStores;
  fields: FieldState;
  superseded(): boolean;
  changes: Follower<{ settings?: Settings | null; changed?: string[] | null }>;
  knowledgeChanges: Follower<{ reason?: string } | undefined>;
  close(): void;
  openLicenses(): Promise<void>;
  repositoryUrl: string;
};

/** A field being typed in is not overwritten by a change made elsewhere. */
export const isTyping = (el: { type: string } | null): boolean => !!el && (el as unknown) === activeElementInPage() && (el.type === 'text' || el.type === 'number' || el.type === 'textarea');

const harnessToggles = (body: HTMLElement) => [...body.querySelectorAll<HTMLInputElement>('.sv-harness-toggle')];
const controlOf = (body: HTMLElement, key: string): Control | null => (key === 'disabledHarnesses' ? harnessToggles(body)[0] : body.querySelector<Control>('#' + String(CONTROL_IDS[key]))) || null;
const drawnControl = (body: HTMLElement, key: string): Control => present(controlOf(body, key), `control of ${key}`);

function readControl(body: HTMLElement, key: string): unknown {
  if (key === 'disabledHarnesses')
    return harnessToggles(body)
      .filter((t) => !t.checked)
      .map((t) => t.dataset.harness);
  const el = drawnControl(body, key);
  if (key === 'accentColor') {
    const color = accent().normalize(el.value);
    return color === accent().DEFAULT ? null : color;
  }
  if (el.type === 'checkbox') return el.checked;
  if (el.type === 'number') return el.value.trim() === '' ? null : Number(el.value);
  if (key === 'permissionMode') return el.value || null;
  return el.value;
}

/** The CLI toggle that is the last one on is locked (the form draws the lock and why). */
function syncHarnessLock(c: Ctx): void {
  const toggles = harnessToggles(c.body);
  const on = toggles.filter((t) => t.checked);
  c.fields.setLocked(new Set(on.length === 1 ? on.map((t) => String(t.dataset.harness)) : []));
}

function showAccent(body: HTMLElement, color: string): void {
  const group = body.querySelector('.sv-accent');
  if (!group) return;
  group.querySelectorAll<HTMLElement>('.sv-accent-swatch').forEach((b) => {
    const on = b.dataset.accent === color;
    b.classList.toggle('on', on);
    b.setAttribute('aria-pressed', String(on));
  });
  const picker = present(group.querySelector<HTMLInputElement>('#sv-accent-color'), 'accent picker');
  if (picker.value !== color) picker.value = color;
}

/** Shows or hides the accent's field as the theme `themeId` takes it or not. */
const accentFieldShower =
  (body: HTMLElement) =>
  (themeId: unknown): void => {
    const field = body.querySelector<HTMLElement>('#sv-accent-field');
    if (field) field.hidden = !accentShown(themeId);
  };

/** A theme or a font is applied to the app at once. */
function applyLook(key: string, value: unknown, showAccentField: (themeId: unknown) => void): void {
  if (key === 'appTheme') {
    appTheme()?.apply(value);
    showAccentField(value);
  }
  if (key === 'uiFont' || key === 'codeFont') appFont()?.apply(key, value);
}

function writeControl(c: Ctx, key: string, value: unknown): void {
  if (key === 'disabledHarnesses') {
    const off = new Set<unknown>([value ?? []].flat());
    for (const t of harnessToggles(c.body)) t.checked = !off.has(t.dataset.harness);
    syncHarnessLock(c);
    return;
  }
  if (key === 'accentColor') {
    showAccent(c.body, accent().apply(value));
    return;
  }
  applyLook(key, value, accentFieldShower(c.body));
  const el = controlOf(c.body, key);
  if (!el) return;
  if (el.type === 'checkbox') el.checked = !!value;
  else Reflect.set(el, 'value', value ?? '');
}

const controlsOf = (c: Ctx): PanelControls => ({
  of: (key) => controlOf(c.body, key),
  drawn: (key) => drawnControl(c.body, key),
  read: (key) => readControl(c.body, key),
  write: (key, value) => writeControl(c, key, value),
  typing: isTyping,
  toggles: () => harnessToggles(c.body),
  syncLock: () => syncHarnessLock(c),
});

/** The theme and the fonts follow their select. */
function bindLooks(controls: PanelControls, showAccentField: (themeId: unknown) => void): void {
  const themeSelect = controls.of('appTheme');
  themeSelect?.addEventListener('change', () => {
    appTheme()?.apply(themeSelect.value);
    showAccentField(themeSelect.value);
  });
  for (const key of ['uiFont', 'codeFont']) {
    const select = controls.of(key);
    select?.addEventListener('change', () => appFont()?.apply(key, select.value));
  }
}

/** The accent's swatches and picker: shown as picked, saved when chosen. */
function bindAccent(body: HTMLElement, save: () => void): void {
  const accentGroup = body.querySelector<HTMLElement>('.sv-accent');
  if (accentGroup && accentColor()) {
    const picker = present(accentGroup.querySelector<HTMLInputElement>('#sv-accent-color'), 'accent picker');
    const choose = (color: unknown) => {
      showAccent(body, accent().apply(color));
      save();
    };
    accentGroup.querySelectorAll<HTMLElement>('.sv-accent-swatch').forEach((b) => {
      b.onclick = () => choose(b.dataset.accent);
    });
    picker.addEventListener('input', () => {
      accent().apply(picker.value);
    });
    picker.addEventListener('change', () => choose(picker.value));
  }
}

function fillTemplates(body: HTMLElement): void {
  const openTemplates = body.querySelector<HTMLElement>('#sv-open-templates');
  if (openTemplates) {
    api()
      .listTemplates()
      .then((result) => {
        const dirEl = body.querySelector('#sv-templates-dir');
        if (dirEl && result?.dir) dirEl.textContent = result.dir;
        openTemplates.onclick = () => {
          if (result?.dir) api().openPath(result.dir);
        };
      })
      .catch(() => {});
  }
}

function engineText(status: TerminalEngineAnswer | null): string {
  if (status?.engine !== 'hc') return `Now: inside Axiboard. ${status?.reason || ''}`;
  const from = status.source === 'bundled' ? 'the copy inside the app' : status.path;
  return `Now: herdr-core ${status.version} (${from}), session "${status.session}".`;
}

function fillEngineStatus(body: HTMLElement): void {
  const engineStatus = body.querySelector('#sv-terminal-engine-status');
  if (engineStatus && api().getTerminalEngine) {
    api()
      .getTerminalEngine?.()
      .then((status) => {
        engineStatus.textContent = engineText(status);
      })
      .catch(() => {});
  }
}

/** The page's buttons, and the two facts it asks for. */
function bindButtons(c: Ctx): void {
  const { body } = c;
  present(body.querySelector('#sv-close-btn'), 'close button').addEventListener('click', () => c.close());
  fillTemplates(body);
  fillEngineStatus(body);
  const githubBtn = body.querySelector('#sv-github-btn');
  if (githubBtn) githubBtn.addEventListener('click', () => api().openExternal(c.repositoryUrl));
  const licensesBtn = body.querySelector('#sv-licenses-btn');
  if (licensesBtn)
    licensesBtn.addEventListener('click', () => {
      void c.openLicenses();
    });
}

/** Starts the Editor, Node Knowledge and Prompt improver sections of the page. */
function drawSections(c: Ctx): void {
  const { body } = c;
  const editorSection = body.querySelector<HTMLElement>('#sv-editor');
  if (editorSection) hideTabIfEmpty(body, 'editor', editorSection);
  const knowledgeSection = body.querySelector<HTMLElement>('#sv-knowledge');
  if (knowledgeSection) {
    const live = () => !c.superseded() && knowledgeSection.isConnected;
    void c.stores.knowledge.render({
      follow: (onChange) => {
        if (live()) c.knowledgeChanges.follow(onChange, live);
      },
    });
  }
  const improverSection = body.querySelector<HTMLElement>('#sv-prompt-improver');
  if (improverSection) {
    hideTabIfEmpty(body, 'improver', improverSection);
    c.stores.improver.afterDraw = () => hideTabIfEmpty(body, 'improver', improverSection);
    void c.stores.improver.render().catch(() => {});
  }
}

async function hideFolder(c: Ctx): Promise<void> {
  if (!confirmOnTarget(`Hide project "${c.shortName}" from Axiboard?\n\nThis hides the project from the sidebar. Your session files are not deleted.`)) return;
  await api().removeProject(present(c.projectPath, 'folder to hide'));
  if (!c.superseded()) c.changes.stop();
  present(document.getElementById('settings-viewer'), 'settings viewer').style.display = 'none';
  present(document.getElementById('placeholder'), 'placeholder').style.display = 'flex';
  void loadProjects();
}

/** Gives the drawn page its behaviour; returns what undoes it. */
export function bindPanel(c: Ctx): () => void {
  const { body, data } = c;
  const isProject = data.isProject;
  let globalSettings = data.globalSettings;
  const values = valuesOf({
    ...data,
    get globalSettings() {
      return globalSettings;
    },
  });
  const controls = controlsOf(c);

  const form = present(body.querySelector<HTMLElement>('.settings-form'), 'settings form');
  if (!isProject) bindTabs(body);
  const unbindSearch = bindSettingsSearch(form);
  controls.syncLock();

  // --- Saving: each setting as it changes ---
  const drawnKeys = Object.keys(CONTROL_IDS).filter((key) => controls.of(key));
  const saving = bindSaving({ body, fields: c.fields, settingsKey: c.settingsKey, isProject, controls, values, drawnKeys });
  bindLooks(controls, accentFieldShower(body));
  bindAccent(body, () => saving.save('accentColor'));
  c.changes.follow(
    ({ settings, changed }) => {
      const next: Settings = settings || {};
      if (isProject) globalSettings = next;
      for (const key of changed || []) saving.follow(key, next);
    },
    () => !c.superseded() && form.isConnected,
  );

  // --- Actions and the sections that draw themselves ---
  bindButtons(c);
  drawSections(c);
  const donateSlot = body.querySelector('#sv-donate');
  const donateBox = donateSlot ? donateSlot.appendChild(buildDonateBox()) : null;
  const removeBtn = body.querySelector('#sv-remove-btn');
  if (removeBtn)
    removeBtn.addEventListener('click', () => {
      void hideFolder(c);
    });
  // What outlives the form when it goes: each one would keep it alive, and with it every form before.
  return () => {
    unbindSearch();
    c.stores.improver.dispose();
    if (donateBox) unmountIsland(donateBox);
  };
}
