// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The shapes of the settings catalog (settings-model.ts).
import type { FieldChoice } from './settings-choices';

type TabKey = 'computer' | 'application' | 'notifications' | 'features' | 'agents' | 'editor' | 'knowledge' | 'improver' | 'voice';
interface Tab {
  key: TabKey;
  label: string;
}

type FieldKind = 'bool' | 'int' | 'text' | 'path' | 'choice' | 'color' | 'harnesses' | 'editorPrefs';

interface FieldBase {
  key: string;
  tab: Exclude<TabKey, 'computer'>;
  section: string;
  label: string;
  help: string;
  default: unknown;
  /** A folder's own settings can override it (null there = use the global one). */
  folder: boolean;
  min?: number;
  max?: number;
  maxLength?: number;
  /** A text of several lines (the guard's rules); the others are one line. */
  multiline?: boolean;
  /** Each line a regular expression, as the command guard reads them (the guard's rules). */
  expressions?: boolean;
  /** Shown only with this app theme. */
  onlyTheme?: string;
  /** Changed on the computer only: a phone may not. */
  where?: 'computer';
}

/** A 'choice' field names its choices; for shellProfile these are only 'auto': the rest come from the computer. */
type SettingField = FieldBase & ({ kind: Exclude<FieldKind, 'choice'>; choices?: undefined } | { kind: 'choice'; choices: FieldChoice[] });

type EditorPrefName = 'minimap' | 'stickyScroll' | 'whitespace' | 'usageHints' | 'vim';
type EditorPrefs = Record<EditorPrefName, boolean>;

interface EditorPrefInfo {
  name: EditorPrefName | 'languageServers';
  label: string;
  help: string;
  fallback: boolean;
}
interface ThemeChoice {
  value: string;
  label: string;
}

interface KnowledgeConfigField {
  key: string;
  label: string;
  help: string;
  /** A free number rather than a switch or a list. */
  number?: boolean;
  /** A limit CBM can switch off. */
  limit?: boolean;
}

interface PatchContext {
  harnessIds?: string[];
  shellProfileIds?: string[];
}
type PatchResult = { ok: true; patch: Record<string, unknown> } | { ok: false; error: string };

/** A setting the search looks through. */
interface SearchableSetting {
  title: string;
  description: string;
}
interface SearchFound<T> {
  titles: T[];
  descriptions: T[];
}

export type { TabKey, Tab, FieldKind, SettingField, EditorPrefName, EditorPrefs, EditorPrefInfo, ThemeChoice, KnowledgeConfigField, PatchContext, PatchResult, SearchableSetting, SearchFound };
