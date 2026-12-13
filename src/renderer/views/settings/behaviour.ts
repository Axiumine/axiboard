// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the Settings page does once drawn (settings-panel.js after its
// innerHTML): each setting saved as it changes (patch-setting), "Saved" for a
// moment beside it or why it was refused, the field back to the saved value;
// the theme, accent and fonts shown at once; a folder's "Use global default";
// the tabs; changes made elsewhere followed; the buttons; and the sections
// that draw themselves started in the legacy order.
import * as SettingsModel from '../../../../shared/src/settings-model';
import { confirmOnTarget } from '../../ui/overlay-target';
import { activeElementInPage } from '../sidebar/owner-document';
import { bindSettingsSearch } from './search';
import { accentShown, valuesOf } from './SettingsForm';
import type { FormData, Settings } from './SettingsForm';
import type { SectionStores } from './sections';
import type { FieldState } from './field-state';
import { loadProjects } from '../../app/shell/projects';
import { buildDonateBox } from '../donate/island';
import { unmountIsland } from '../../app/mount';

/** The control of each setting the panel draws. */
export const CONTROL_IDS: Record<string, string> = {
  disabledHarnesses: 'sv-harness-toggle',
  permissionMode: 'sv-perm-mode', worktree: 'sv-worktree', worktreeName: 'sv-worktree-name', chrome: 'sv-chrome',
  addDirs: 'sv-add-dirs', codexSandbox: 'sv-codex-sandbox', codexApproval: 'sv-codex-approval', codexModel: 'sv-codex-model',
  preLaunchCmd: 'sv-pre-launch', appTheme: 'sv-app-theme', accentColor: 'sv-accent-color', uiFont: 'sv-ui-font', codeFont: 'sv-code-font',
  shellProfile: 'sv-shell-profile', visibleSessionCount: 'sv-visible-count', sessionMaxAgeDays: 'sv-max-age', navBackDepth: 'sv-nav-back-depth',
  terminalEngine: 'sv-terminal-engine', projectsRoot: 'sv-projects-root', mcpEmulation: 'sv-mcp-emulation', ideBasePort: 'sv-ide-base-port',
  desktopNotifications: 'sv-desktop-notifications', agentSessions: 'sv-agent-sessions',
  agentSessionsMaxChildren: 'sv-agent-sessions-max-children', agentSessionsMaxDepth: 'sv-agent-sessions-max-depth',
  agentSessionsMaxRunning: 'sv-agent-sessions-max-running', agentSessionsGuard: 'sv-agent-sessions-guard', agentSessionsForbid: 'sv-agent-sessions-forbid',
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
      if (isLive()) { onChange(event); return; }
      off();
      if (current === off) current = null;
    });
    current = off;
  }
  return { follow, stop };
}

type Accent = { DEFAULT: string; normalize(c: unknown): string; apply(c: unknown): string };
type W = {
  api: {
    patchSetting(key: string, patch: Settings): Promise<{ ok?: boolean; settings: Settings; error?: string } | null>;
    listTemplates(): Promise<{ dir?: string } | null>;
    openPath(path: string): void;
    getTerminalEngine?: () => Promise<{ engine?: string; version?: string; source?: string; path?: string; session?: string; reason?: string } | null>;
    openExternal(url: string): void;
    getAppVersion(): Promise<string>;
    onUpdaterEvent(cb: (type: string, data: { version?: string; percent?: number }) => void): (() => void) | undefined;
    updaterCheck(): void;
    removeProject(path: string): Promise<unknown>;
  };
  AccentColor?: Accent;
  AppTheme?: { apply(id: unknown): void };
  AppFont?: { apply(key: string, value: unknown): void };
};
const w = (): W => window as unknown as W;

type Ctx = {
  body: HTMLElement;
  data: FormData;
  settingsKey: string;
  projectPath: string | undefined;
  shortName: string;
  stores: SectionStores;
  fields: FieldState;
  superseded(): boolean;
  changes: Follower<{ settings?: Settings; changed?: string[] }>;
  knowledgeChanges: Follower<{ reason?: string }>;
  close(): void;
  openLicenses(): Promise<void>;
  repositoryUrl: string;
};

/** A field being typed in is not overwritten by a change made elsewhere. */
export const isTyping = (el: { type: string } | null): boolean => !!el && (el as unknown) === activeElementInPage() && (el.type === 'text' || el.type === 'number' || el.type === 'textarea');
/** A field's control as the panel reads it: an input, a select or a textarea. */
type Control = HTMLElement & { type: string; value: string; checked: boolean; disabled: boolean };

/** Gives the drawn page its behaviour; returns what undoes it. */
/**
 * The version, the "Check for updates" button and what the updater says. Answers the function that stops listening to
 * the updater: the listener holds the form, which would stay alive, and with it every form before, if it went on.
 */
function bindUpdates(body: HTMLElement): (() => void) | undefined {
  const checkUpdatesBtn = body.querySelector('#sv-check-updates-btn');
  if (!checkUpdatesBtn) return undefined;
  const updateStatusEl = body.querySelector('#sv-update-status');
  void w().api.getAppVersion().then(v => {
    const el = body.querySelector('#sv-current-version');
    if (el) el.textContent = `v${v}`;
  });
  checkUpdatesBtn.addEventListener('click', () => { w().api.updaterCheck(); });
  return w().api.onUpdaterEvent((type, info) => {
    if (!updateStatusEl) return;
    switch (type) {
      case 'checking': updateStatusEl.textContent = '— checking…'; break;
      case 'update-available': updateStatusEl.textContent = `— v${info.version} available`; break;
      case 'update-not-available': updateStatusEl.textContent = '— up to date'; break;
      case 'download-progress': updateStatusEl.textContent = `— downloading ${Math.round(info.percent!)}%`; break;
      case 'update-downloaded': updateStatusEl.textContent = `— v${info.version} ready, restart to update`; break;
      case 'error': updateStatusEl.textContent = '— check failed'; break;
    }
  });
}

export function bindPanel(c: Ctx): () => void {
  const { body, data } = c;
  const isProject = data.isProject;
  let globalSettings = data.globalSettings;
  const values = valuesOf({ ...data, get globalSettings() { return globalSettings; } } as FormData);

  const harnessToggles = () => [...body.querySelectorAll<HTMLInputElement>('.sv-harness-toggle')];
  const controlOf = (key: string): Control | null =>
    ((key === 'disabledHarnesses' ? harnessToggles()[0] : body.querySelector('#' + CONTROL_IDS[key])) as Control | undefined) || null;

  function readControl(key: string): unknown {
    if (key === 'disabledHarnesses') return harnessToggles().filter(t => !t.checked).map(t => t.dataset.harness);
    const el = controlOf(key)!;
    if (key === 'accentColor') {
      const accent = w().AccentColor!;
      const color = accent.normalize(el.value);
      return color === accent.DEFAULT ? null : color;
    }
    if (el.type === 'checkbox') return el.checked;
    if (el.type === 'number') return el.value.trim() === '' ? null : Number(el.value);
    if (key === 'permissionMode') return el.value || null;
    return el.value;
  }

  function writeControl(key: string, value: unknown): void {
    if (key === 'disabledHarnesses') {
      const off = new Set((value as string[]) || []);
      for (const t of harnessToggles()) t.checked = !off.has(t.dataset.harness!);
      syncHarnessLock();
      return;
    }
    if (key === 'accentColor') { showAccent(w().AccentColor!.apply(value)); return; }
    if (key === 'appTheme') {
      w().AppTheme?.apply(value);
      showAccentField(value as string);
    }
    if (key === 'uiFont' || key === 'codeFont') w().AppFont?.apply(key, value);
    const el = controlOf(key);
    if (!el) return;
    if (el.type === 'checkbox') el.checked = !!value;
    else el.value = (value ?? '') as string;
  }

  const showsValue = (key: string, value: unknown) => JSON.stringify(readControl(key)) === JSON.stringify(value ?? null);

  /** The CLI toggle that is the last one on is locked (the form draws the lock and why). */
  function syncHarnessLock() {
    const toggles = harnessToggles();
    const on = toggles.filter(t => t.checked);
    c.fields.setLocked(new Set(on.length === 1 ? [on[0]!.dataset.harness!] : []));
  }

  function showAccent(color: string) {
    const group = body.querySelector('.sv-accent');
    if (!group) return;
    group.querySelectorAll<HTMLElement>('.sv-accent-swatch').forEach(b => {
      const on = b.dataset.accent === color;
      b.classList.toggle('on', on);
      b.setAttribute('aria-pressed', String(on));
    });
    const picker = group.querySelector<HTMLInputElement>('#sv-accent-color')!;
    if (picker.value !== color) picker.value = color;
  }

  function showAccentField(themeId: string) {
    const field = body.querySelector<HTMLElement>('#sv-accent-field');
    if (field) field.hidden = !accentShown(themeId);
  }

  function bindTabs() {
    const tabs = [...body.querySelectorAll<HTMLElement>('.settings-tab')];
    const select = (tab: HTMLElement) => {
      for (const t of tabs) {
        const on = t === tab;
        t.classList.toggle('active', on);
        t.setAttribute('aria-selected', String(on));
        t.tabIndex = on ? 0 : -1;
        body.querySelector<HTMLElement>(`.settings-pane[data-tab="${t.dataset.tab}"]`)!.hidden = !on;
      }
      body.scrollTop = 0;
    };
    for (const tab of tabs) {
      tab.addEventListener('click', () => select(tab));
      tab.addEventListener('keydown', (e) => {
        const shown = tabs.filter(t => !t.hidden);
        const i = shown.indexOf(tab);
        const next = ({ ArrowRight: shown[(i + 1) % shown.length], ArrowLeft: shown[(i - 1 + shown.length) % shown.length], Home: shown[0], End: shown[shown.length - 1] } as Record<string, HTMLElement | undefined>)[e.key];
        if (!next) return;
        e.preventDefault();
        select(next);
        next.focus();
      });
    }
  }
  function hideTabIfEmpty(key: string, section: HTMLElement) {
    const tab = body.querySelector<HTMLElement>(`.settings-tab[data-tab="${key}"]`);
    if (tab) tab.hidden = section.hidden || !section.innerHTML.trim();
  }

  const form = body.querySelector<HTMLElement>('.settings-form')!;
  if (!isProject) bindTabs();
  const unbindSearch = bindSettingsSearch(form);
  syncHarnessLock();

  // --- Saving: each setting as it changes ---
  const drawnKeys = Object.keys(CONTROL_IDS).filter(key => controlOf(key));
  const useGlobalBox = (key: string) => body.querySelector<HTMLInputElement>(`.use-global-cb[data-field="${key}"]`);
  const saved: Record<string, unknown> = {};
  for (const key of drawnKeys) saved[key] = values.usesGlobal(key) ? null : readControl(key);
  const queues: Record<string, Promise<unknown>> = {};
  const enqueue = (key: string, job: () => Promise<void> | void) => (queues[key] = (queues[key] || Promise.resolve()).then(job).catch(() => {}));
  const saveField = (key: string, value: unknown, slot: string) => enqueue(key, () => writeField(key, value, slot));
  async function writeField(key: string, value: unknown, slot: string) {
    const patch = SettingsModel.changedPatch(key, value, saved[key]);
    if (!patch) return;
    const res = await w().api.patchSetting(c.settingsKey, patch).catch((err: Error) => ({ ok: false, error: err.message, settings: {} }));
    if (res && res.ok) {
      saved[key] = (res.settings as Settings)[key] ?? null;
      if (!showsValue(key, saved[key])) writeControl(key, saved[key]);
      const keptOn = key === 'disabledHarnesses' && ((saved[key] as string[]) || []).length < (patch[key] as string[]).length;
      if (keptOn) c.fields.noteError(slot, 'Kept on — at least one CLI must stay enabled');
      else c.fields.noteSaved(slot);
      if (key === 'mcpEmulation') c.fields.notice(slot, 'IDE Emulation setting changed. New sessions will use the updated setting — running sessions are not affected.');
      if (key === 'ideBasePort') c.fields.notice(slot, 'IDE port changed. New sessions start from it — running sessions keep their port.');
    } else {
      writeControl(key, saved[key]);
      c.fields.noteError(slot, (res && res.error) || 'Not saved');
    }
    if (isProject) showFolderValue(key);
  }
  function showFolderValue(key: string) {
    const box = useGlobalBox(key);
    if (!box) return;
    box.checked = saved[key] === null;
    controlOf(key)!.disabled = box.checked;
    if (box.checked) writeControl(key, values.inheritedValue(key));
  }
  for (const key of drawnKeys) {
    if (key === 'disabledHarnesses' || key === 'accentColor') continue;
    const el = controlOf(key)!;
    el.addEventListener('change', () => saveField(key, readControl(key), key));
  }
  for (const toggle of harnessToggles()) {
    toggle.addEventListener('change', () => {
      syncHarnessLock();
      saveField('disabledHarnesses', readControl('disabledHarnesses'), `harness:${toggle.dataset.harness}`);
    });
  }
  body.querySelectorAll<HTMLInputElement>('.use-global-cb').forEach(cb => {
    cb.addEventListener('change', () => {
      const key = cb.dataset.field!;
      controlOf(key)!.disabled = cb.checked;
      if (!cb.checked) { saveField(key, readControl(key), key); return; }
      writeControl(key, values.inheritedValue(key));
      saveField(key, null, key);
    });
  });
  const themeSelect = controlOf('appTheme');
  themeSelect?.addEventListener('change', () => {
    w().AppTheme?.apply(themeSelect.value);
    showAccentField(themeSelect.value);
  });
  for (const key of ['uiFont', 'codeFont']) {
    const select = controlOf(key);
    select?.addEventListener('change', () => w().AppFont?.apply(key, select.value));
  }
  const accentGroup = body.querySelector<HTMLElement>('.sv-accent');
  if (accentGroup && w().AccentColor) {
    const picker = accentGroup.querySelector<HTMLInputElement>('#sv-accent-color')!;
    const choose = (color: unknown) => {
      showAccent(w().AccentColor!.apply(color));
      saveField('accentColor', readControl('accentColor'), 'accentColor');
    };
    accentGroup.querySelectorAll<HTMLElement>('.sv-accent-swatch').forEach(b => { b.onclick = () => choose(b.dataset.accent); });
    picker.addEventListener('input', () => { w().AccentColor!.apply(picker.value); });
    picker.addEventListener('change', () => choose(picker.value));
  }
  c.changes.follow(({ settings, changed }) => {
    const next: Settings = settings || {};
    if (isProject) globalSettings = next;
    for (const key of changed || []) {
      if (!drawnKeys.includes(key)) continue;
      if (isProject) {
        if (useGlobalBox(key)?.checked) writeControl(key, values.inheritedValue(key));
        continue;
      }
      saved[key] = next[key] ?? null;
      const el = controlOf(key);
      if (!isTyping(el)) writeControl(key, saved[key]);
      else el!.addEventListener('blur', () => enqueue(key, () => { if (!showsValue(key, saved[key])) writeControl(key, saved[key]); }), { once: true });
    }
  }, () => !c.superseded() && form.isConnected);

  // --- Actions and the sections that draw themselves ---
  body.querySelector('#sv-close-btn')!.addEventListener('click', () => c.close());
  const openTemplates = body.querySelector<HTMLElement>('#sv-open-templates');
  if (openTemplates) {
    w().api.listTemplates().then(result => {
      const dirEl = body.querySelector('#sv-templates-dir');
      if (dirEl && result?.dir) dirEl.textContent = result.dir;
      openTemplates.onclick = () => { if (result?.dir) w().api.openPath(result.dir); };
    }).catch(() => {});
  }
  const engineStatus = body.querySelector('#sv-terminal-engine-status');
  if (engineStatus && w().api.getTerminalEngine) {
    w().api.getTerminalEngine!().then(status => {
      engineStatus.textContent = status?.engine === 'hc'
        ? `Now: herdr-core ${status.version} (${status.source === 'bundled' ? 'the copy inside the app' : status.path}), session "${status.session}".`
        : `Now: inside Axiboard. ${status?.reason || ''}`;
    }).catch(() => {});
  }
  const githubBtn = body.querySelector('#sv-github-btn');
  if (githubBtn) githubBtn.addEventListener('click', () => w().api.openExternal(c.repositoryUrl));
  const licensesBtn = body.querySelector('#sv-licenses-btn');
  if (licensesBtn) licensesBtn.addEventListener('click', () => { void c.openLicenses(); });
  const editorSection = body.querySelector<HTMLElement>('#sv-editor');
  if (editorSection) hideTabIfEmpty('editor', editorSection);
  const knowledgeSection = body.querySelector<HTMLElement>('#sv-knowledge');
  if (knowledgeSection) {
    const live = () => !c.superseded() && knowledgeSection.isConnected;
    void c.stores.knowledge.render({ follow: onChange => { if (live()) c.knowledgeChanges.follow(onChange, live); } });
  }
  const improverSection = body.querySelector<HTMLElement>('#sv-prompt-improver');
  if (improverSection) {
    hideTabIfEmpty('improver', improverSection);
    c.stores.improver.afterDraw = () => hideTabIfEmpty('improver', improverSection);
    void c.stores.improver.render().catch(() => {});
  }
  const donateSlot = body.querySelector('#sv-donate');
  const donateBox = donateSlot ? donateSlot.appendChild(buildDonateBox()) : null;
  const offUpdater = bindUpdates(body);
  const removeBtn = body.querySelector('#sv-remove-btn');
  if (removeBtn) {
    removeBtn.addEventListener('click', async () => {
      if (!confirmOnTarget(`Hide project "${c.shortName}" from Axiboard?\n\nThis hides the project from the sidebar. Your session files are not deleted.`)) return;
      await w().api.removeProject(c.projectPath!);
      if (!c.superseded()) c.changes.stop();
      document.getElementById('settings-viewer')!.style.display = 'none';
      document.getElementById('placeholder')!.style.display = 'flex';
      void loadProjects();
    });
  }
  // What outlives the form when it goes: each one would keep it alive, and with it every form before.
  return () => {
    unbindSearch();
    offUpdater?.();
    c.stores.improver.dispose();
    if (donateBox) unmountIsland(donateBox);
  };
}
