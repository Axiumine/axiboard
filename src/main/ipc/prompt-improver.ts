// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The prompt improver (prompt-improver.js): a prompt rewritten with a
// session's CLI, or the one chosen in Settings, run once out of sight; a
// rewrite cancelled; and its settings, `promptImprover` in the global settings
// (prompt-improver-model.js). Moved from main.js unchanged, with
// promptImproverSettings, which only these handlers used; register() is called
// where main.js registered the handlers, and main.js's state is read through
// `get` when a page asks.

import type { Checked, IpcMainLike } from './handler-types';

interface ImproverSettings {
  models?: object;
}

interface SettingsChanges {
  models?: object;
}

export interface PromptImproverDeps {
  promptImprover: {
    improve(sessionId: unknown, prompt: unknown, options?: Partial<{ mode: string | undefined; runtime: string | null }>): unknown;
    cancel(sessionId: unknown): unknown;
  };
  PromptImproverModel: {
    normalizeSettings(settings: unknown): ImproverSettings;
    validateSettings(changes: unknown): { ok: boolean; error?: string };
    DEFAULT_TEMPLATE: string;
    PLACEHOLDERS: unknown;
  };
  getSetting: Checked<(key: string) => { promptImprover?: unknown } | null | undefined>;
  setSetting: Checked<(key: string, value: object) => void>;
  commandCatalog: { clis(): string[] };
  harnessEnabled: (id: string) => boolean;
  emit: (channel: string, ...args: unknown[]) => void;
}

export function register(ipcMain: IpcMainLike, get: () => PromptImproverDeps): void {
  function promptImproverSettings() {
    const { PromptImproverModel, getSetting } = get();
    return PromptImproverModel.normalizeSettings((getSetting('global') || {}).promptImprover);
  }

  ipcMain.handle('improve-prompt', (_event: unknown, sessionId: unknown, prompt: unknown, options: unknown) => {
    const opts: { mode?: unknown; runtime?: unknown } = options && typeof options === 'object' ? options : {};
    return get().promptImprover.improve(sessionId, prompt, {
      mode: typeof opts.mode === 'string' ? opts.mode : undefined,
      runtime: typeof opts.runtime === 'string' ? opts.runtime : null,
    });
  });
  ipcMain.handle('cancel-prompt-improvement', (_event: unknown, sessionId: unknown) => ({ ok: get().promptImprover.cancel(sessionId) }));
  ipcMain.handle('get-prompt-improver-settings', () => ({
    settings: promptImproverSettings(),
    defaultTemplate: get().PromptImproverModel.DEFAULT_TEMPLATE,
    placeholders: get().PromptImproverModel.PLACEHOLDERS,
    clis: get().commandCatalog.clis().filter(get().harnessEnabled),
  }));
  // A change to some of the settings: the rest stay as they are; `template: null`
  // goes back to the default improver prompt.
  ipcMain.handle('set-prompt-improver-settings', (_event: unknown, changes: SettingsChanges | null | undefined) => {
    const { PromptImproverModel, setSetting, getSetting, emit } = get();
    const checked = PromptImproverModel.validateSettings(changes);
    if (!checked.ok) return { ok: false, error: checked.error };
    const current = promptImproverSettings();
    const next = PromptImproverModel.normalizeSettings({
      ...current,
      ...changes,
      models: { ...current.models, ...((changes && changes.models) || {}) },
    });
    setSetting('global', { ...(getSetting('global') || {}), promptImprover: next });
    emit('prompt-improver-settings-changed', next);
    return { ok: true, settings: next };
  });
}
