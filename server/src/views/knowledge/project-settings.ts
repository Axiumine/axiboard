// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A project's code graph settings as rows, each with what picking it saves.
import { INDEX_MODES, TOOL_PROFILES } from '@axiboard/shared/knowledge-model';
import { folderLabel } from '@axiboard/shared/knowledge-view';
import type { KnowledgeSettings, KnowledgeStatus } from '@axiboard/shared/remote/dto-review';
import type { Choice } from '../../ui/contract';
import type { SettingsPatch } from './actions';

export interface SettingRow extends Choice {
  /** What picking the row saves; null for a row that picks from `options` first. */
  readonly patch: SettingsPatch | null;
  readonly options: readonly Choice[];
}

const onOff = (on: boolean): string => (on ? 'On' : 'Off');

const TOGGLES = [
  { key: 'enabled', label: 'Use the code graph', help: "On in new projects. Index the project folder and the attached folders (each one that joins, and those without a graph when turned on), one graph each, keep the graphs fresh, tell the project's agents about them, and give their sessions the graph's tools." },
  { key: 'autoRefresh', label: 'Refresh automatically', help: 'After a commit, a checkout or saved files.' },
  { key: 'crossRepo', label: 'Link the repositories', help: 'Find the calls one folder makes into another.' },
] as const;

function toggleRows(settings: KnowledgeSettings): SettingRow[] {
  return TOGGLES.map(({ key, label, help }) => ({ id: key, title: `${label}: ${onOff(settings[key])}`, detail: help, patch: { [key]: !settings[key] }, options: [] }));
}

const asChoices = (list: readonly { id: string; label: string; hint?: string }[]): Choice[] => list.map((c) => ({ id: c.id, title: c.label, ...(c.hint ? { detail: c.hint } : {}) }));

function listRows(settings: KnowledgeSettings): SettingRow[] {
  const mode = INDEX_MODES.find((m) => m.id === settings.mode);
  const profile = TOOL_PROFILES.find((p) => p.id === settings.toolProfile);
  return [
    { id: 'mode', title: `How much to read: ${mode?.label ?? 'Full'}`, detail: mode?.hint ?? '', patch: null, options: asChoices(INDEX_MODES) },
    { id: 'toolProfile', title: `Tools in the sessions: ${profile?.label ?? 'All tools'}`, detail: 'When the computer adds the server to a session.', patch: null, options: asChoices(TOOL_PROFILES) },
  ];
}

/** The switches and lists, then "Share with the team" for each attached folder. */
export function projectSettingRows(status: KnowledgeStatus): SettingRow[] {
  const settings = status.settings;
  const shares = status.folders
    .filter((f) => f.mode !== 'project')
    .map((f): SettingRow => {
      const on = !!settings.share[f.path];
      return { id: `share:${f.path}`, title: `Share with the team, ${folderLabel(f)}: ${onOff(on)}`, detail: f.path, patch: { share: { [f.path]: !on } }, options: [] };
    });
  return [...toggleRows(settings), ...listRows(settings), ...shares];
}

/** What a choice of a list row saves. */
export function pickedPatch(rowId: 'mode' | 'toolProfile', picked: string): SettingsPatch {
  return { [rowId]: picked };
}
