// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The rows of each tab, and the search through all of them: what matches, and in which order, is the shared model's,
// as on the desktop and the phone.
import type { ClaudeAccount } from '@axiboard/shared/remote/dto';
import type { UnattendedSettings } from '@axiboard/shared/remote/dto-agents-unattended';
import type { GlobalSettingsInfo } from '@axiboard/shared/remote/dto-review';
import { SEARCH_GROUPS, searchSettings, searchStatus, searchWhere } from '@axiboard/shared/settings-model';
import type { AllowedThinker } from '../../../../src/common/ipc/voice-plan-api';
import type { SavedCli } from '../../../../src/common/other-clis';
import { firstStepsRow } from '../first-steps/settings-row';
import { supportRow } from '../support/settings-row';
import { licenceRows, sourceRow, versionRow } from './about';
import { accountRows } from './accounts';
import { awayRows } from './away';
import { databaseRows, improverRows, installationRows, installerRows, knowledgeRows, outsideRows, phoneRows, shortcutRows, squadRows } from './links';
import { otherCliRows } from './other-clis';
import { catalogRows, type SettingRow } from './rows';
import { SETTINGS_TABS, isCatalogTab, type SettingsTabKey } from './sections';
import { thinkerRows } from './thinkers';
import { updateRows, type UpdateData } from './update';
import { voiceRows, type VoiceSources } from './voice-rows';

/** What has been read; a tab whose data is missing gives no rows of it. */
export interface SettingsSources extends VoiceSources {
  readonly thinkers?: readonly AllowedThinker[] | undefined;
  readonly info?: GlobalSettingsInfo | undefined;
  readonly update?: UpdateData | null | undefined;
  readonly version?: string | null | undefined;
  readonly away?: UnattendedSettings | null | undefined;
  readonly accounts?: readonly ClaudeAccount[] | null | undefined;
  readonly otherClis?: readonly SavedCli[] | undefined;
}

/** What stands after the settings of Application, in the desktop's order. */
function applicationRows({ update, version }: SettingsSources): SettingRow[] {
  const updates = update ? updateRows(update) : [versionRow(version)];
  return [firstStepsRow(), ...phoneRows(), ...licenceRows(), ...installationRows(), ...updates, sourceRow(), ...databaseRows(), supportRow()];
}

const none = (): SettingRow[] => [];

/** The rows of a tab that are no setting of the catalog. */
const OWN_ROWS: Readonly<Record<SettingsTabKey, (sources: SettingsSources) => SettingRow[]>> = {
  application: applicationRows,
  notifications: none,
  editor: none,
  shortcuts: shortcutRows,
  claude: ({ accounts }) => accountRows(accounts),
  agents: ({ away }) => [...awayRows(away), ...outsideRows()],
  squads: squadRows,
  improver: improverRows,
  voice: none,
  features: none,
  knowledge: knowledgeRows,
  installers: installerRows,
};

/** `more` right after the rows of a section. */
function after(rows: readonly SettingRow[], section: string, more: readonly SettingRow[]): SettingRow[] {
  const at = rows.findLastIndex((row) => row.section === section) + 1;
  return [...rows.slice(0, at), ...more, ...rows.slice(at)];
}

/** The desktop's Other CLIs stand right after the switches of the CLIs, and who may think after who does the work. */
function agentRows(settings: readonly SettingRow[], { otherClis, thinkers }: SettingsSources): SettingRow[] {
  return after(after(settings, 'CLI Agents', otherCliRows(otherClis)), 'Who does the work', thinkerRows(thinkers));
}

export function rowsOfTab(tab: SettingsTabKey, sources: SettingsSources): SettingRow[] {
  const settings = sources.info && isCatalogTab(tab) ? catalogRows(tab, sources.info) : [];
  if (tab === 'voice') return voiceRows(settings, sources);
  const catalog = tab === 'agents' ? agentRows(settings, sources) : settings;
  return [...catalog, ...OWN_ROWS[tab](sources)];
}

/** “Tab › Section” of a row. */
export function whereOf({ tab, section }: SettingRow): string {
  const labels = SETTINGS_TABS.filter(({ key }) => key === tab).map(({ label }) => label);
  return searchWhere(labels.join(''), section);
}

export interface SettingsFound {
  /** The line above the results; '' without a query. */
  readonly status: string;
  /** Found in titles, then in descriptions; a group with nothing is left out. */
  readonly groups: readonly { label: string; rows: readonly SettingRow[] }[];
}

export function findSettings(sources: SettingsSources, query: string): SettingsFound {
  const entries = SETTINGS_TABS.flatMap(({ key }) => rowsOfTab(key, sources)).map((row) => ({ title: row.title, description: row.help, row }));
  const found = searchSettings(entries, query);
  const groups = SEARCH_GROUPS.map(({ key, label }) => ({ label, rows: found[key].map(({ row }) => row) })).filter(({ rows }) => rows.length > 0);
  return { status: searchStatus(query, found.titles.length + found.descriptions.length), groups };
}
