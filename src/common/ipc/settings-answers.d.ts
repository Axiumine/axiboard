// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What main answers the calls of window.api (types.d.ts) that the Settings page makes, as far as it reads them.

export interface LicenseDocument { id: string; title: string; kind: 'text' | 'page' }

export interface TerminalEngineAnswer { engine?: string; version?: string; source?: string; path?: string; session?: string; reason?: string }

/** What a save of settings answers: the settings as they are now, and `error` when it was refused. */
export interface PatchSettingAnswer { ok?: boolean; settings: Record<string, unknown>; error?: string }

/** Whether Claude Code's own settings file has Axiboard's hook, and which file it is. */
export interface SideAnswersAnswer { on: boolean; file: string; error?: string }

export interface KnowledgeBinaryAnswer {
  binary?: {
    found?: { version?: string; source?: string; ok?: boolean; path?: string } | null;
    minimum?: string; latest?: string; updateAvailable?: boolean; pinned?: string; installDir?: string; canDownload?: boolean;
  };
}

export interface KnowledgeConfigAnswer { values: Record<string, string>; keys: Record<string, unknown>; error?: string }

/** The prompt improver's settings (shared/src/prompt-improver-model.ts PromptImproverSettings, which this file does not import). */
export interface ImproverSettingsAnswer {
  enabled: boolean;
  confirm: boolean;
  engine: string;
  context: string;
  recentTurns: number;
  models: Record<string, string>;
  timeoutSec: number;
  template: string | null;
}

export interface ImproverInfoAnswer {
  settings: ImproverSettingsAnswer; defaultTemplate?: string; clis?: string[]; placeholders?: { name: string; description: string }[];
}

export type ImproverSavedAnswer = { ok: true; settings: ImproverSettingsAnswer } | { ok: false; error?: string };
