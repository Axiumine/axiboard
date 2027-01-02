// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { AWAY_IDS } from './away-ids';
import { COMMANDS } from '@axiboard/shared/agents-actions-commands';
import { AWAY_WORDS } from '@axiboard/shared/agents-away-unattended';
import type { PromptImproverInfo } from '@axiboard/shared/remote/dto-review';
import { isFieldShown, searchWhere } from '@axiboard/shared/settings-model';
import { binaryText, knowledgeFields } from '@axiboard/shared/knowledge-config-model';
import type { KnowledgeBinary, KnowledgeConfig } from './knowledge';
import { isSettingHere } from '@/editor/wide-only';
import { TEMPLATES, TEMPLATES_AFTER, computerHas, fieldsFor, harnessHelp, terminalEngineNow, type CatalogTabKey } from '@axiboard/shared/settings-fields';
import { COMPUTER, EXTERNAL_APPS, IMPROVER, IMPROVER_INTRO, VOICE_TRY, addressesText, desktopVersionText, mobileVersionText, pairedText, shortcutRow, templateOwner } from './rows';
import type { PhoneSettingsTab } from './tabs';
import type { GlobalSettingsInfo } from './types';

// What the Settings search looks through: every row each tab shows, with the
// title and the description it shows, in the tabs' order and from the top of
// each. The tabs draw only the chosen one, so the rows are listed here from
// the same data. What matches, and in which order, is the shared model's
// (searchSettings), as on the desktop.

/** A row of a tab: `id` is its SettingRow's, which a result leads to. */
export interface SettingsEntry {
  tab: PhoneSettingsTab;
  id: string;
  title: string;
  description: string;
  where: string;
}

/** What the Computer tab shows of the paired computer: never its keys. */
export interface ComputerInfo {
  desktop: { addresses: string[]; port: number; pairedAt: number };
  /** The names of every paired computer. */
  computers: string[];
  /** The names of the ways to reach it, when there is a choice. */
  routes: string[];
  /** The computer's answer, while connected. */
  hello: { appVersion: string; deviceName: string } | null;
  /** Offline, the tab offers to reconnect. */
  offline: boolean;
  mobileVersion: string | null;
  /** This build can stay connected in the background (Android). */
  keepAlive: boolean;
  /** This phone can sign a yes to the screen of that computer. */
  screenYes: boolean;
}

/** What has been read of each tab; a tab whose data is missing gives no rows. */
export interface SettingsSources {
  computer?: ComputerInfo;
  global?: GlobalSettingsInfo;
  binary?: KnowledgeBinary;
  config?: KnowledgeConfig;
  improver?: PromptImproverInfo;
  /** The computer has the settings of "While you are away". */
  away?: boolean;
  /** The computer lets a device see and change the apps outside Axiboard. */
  externalApps?: boolean;
  /** False in a window as narrow as a phone's, which has not every setting of the editor. */
  isWide?: boolean;
}

type Row = { id: string; title: string; description?: string; section?: string };

export function settingsEntries(tabs: readonly { key: PhoneSettingsTab; label: string }[], sources: SettingsSources): SettingsEntry[] {
  return tabs.flatMap(({ key, label }) => rowsOf(key, sources).map(({ id, title, description = '', section = '' }) => ({ tab: key, id, title, description, where: searchWhere(label, section) })));
}

function rowsOf(tab: PhoneSettingsTab, sources: SettingsSources): Row[] {
  switch (tab) {
    case 'computer':
      return sources.computer ? computerRows(sources.computer) : [];
    case 'application':
    case 'notifications':
    case 'features':
    case 'agents':
    case 'voice':
    case 'editor':
      return sources.global ? [...catalogRows(tab, sources.global, sources.isWide !== false), ...(tab === 'voice' ? [VOICE_TRY] : []), ...(tab === 'agents' && sources.away ? AWAY_ROWS : []), ...(tab === 'agents' && sources.externalApps ? [EXTERNAL_APPS] : [])] : [];
    case 'knowledge':
      return sources.binary ? knowledgeRows(sources.binary, sources.config) : [];
    case 'improver':
      return sources.improver ? improverRows(sources.improver) : [];
    case 'shortcuts':
      // The commands are the same with every computer that has the tab.
      return COMMANDS.map((command) => ({ ...shortcutRow(command), section: command.group }));
    default:
      return [];
  }
}

const away = (id: keyof typeof AWAY_IDS, title: string, description = ''): Row => ({ id: AWAY_IDS[id], title, description, section: AWAY_WORDS.away });

/** The rows of AwaySettings, in its order. */
const AWAY_ROWS: readonly Row[] = [
  away('byDay', AWAY_WORDS.byDay, AWAY_WORDS.byDayText),
  away('atNight', AWAY_WORDS.atNight, AWAY_WORDS.atNightText),
  away('nightHours', AWAY_WORDS.nightHours),
  away('unread', AWAY_WORDS.unread),
  away('morning', AWAY_WORDS.morning, AWAY_WORDS.morningText),
  away('queue', AWAY_WORDS.queue),
];

function computerRows({ desktop, computers, routes, hello, offline, mobileVersion, keepAlive, screenYes }: ComputerInfo): Row[] {
  const rows: (Row | false)[] = [
    { id: 'computers', title: COMPUTER.computers, description: computers.join(', ') },
    routes.length > 1 && { id: 'route', title: COMPUTER.route, description: routes.join(', ') },
    { id: 'desktop-version', title: COMPUTER.desktopVersion, description: desktopVersionText(hello?.appVersion) },
    { id: 'mobile-version', title: COMPUTER.mobileVersion, description: mobileVersionText(mobileVersion) },
    { id: 'source', title: COMPUTER.source, description: COMPUTER.sourceAddress },
    { id: 'licenses', title: COMPUTER.licenses, description: COMPUTER.licensesHelp },
    !!hello && { id: 'device', title: COMPUTER.device, description: hello.deviceName },
    { id: 'addresses', title: COMPUTER.addresses, description: addressesText(desktop) },
    { id: 'paired', title: COMPUTER.paired, description: pairedText(desktop) },
    screenYes && { id: 'screen-yes', title: COMPUTER.screenYes, description: COMPUTER.screenYesHelp },
    { id: 'notifications', title: COMPUTER.notifications, description: COMPUTER.notificationsHelp },
    keepAlive && { id: 'keep-connected', title: COMPUTER.keepConnected, description: COMPUTER.keepConnectedHelp },
    offline && { id: 'reconnect', title: COMPUTER.reconnect },
    { id: 'add-computer', title: COMPUTER.add },
    { id: 'forget', title: COMPUTER.forget },
  ];
  return rows.filter((row): row is Row => !!row);
}

function catalogRows(tab: CatalogTabKey, info: GlobalSettingsInfo, isWide: boolean): Row[] {
  return fieldsFor(tab).flatMap(({ section, fields }) =>
    fields
      .filter((f) => isSettingHere(f.key, isWide) && isFieldShown(f, info.values) && computerHas(f, info))
      .flatMap((field): Row[] => {
        // A switch per CLI, each with its own row.
        if (field.kind === 'harnesses') {
          return info.options.harnesses.map((h) => ({ id: `harness:${h.id}`, title: h.label, description: harnessHelp(h.id), section }));
        }
        const help = field.key === 'terminalEngine' ? `${field.help} ${terminalEngineNow(info.options.terminalEngine)}` : field.help;
        const row = { id: field.key, title: field.label, description: help, section };
        if (field.key !== TEMPLATES_AFTER) return [row];
        return [row, { id: 'templates', title: TEMPLATES.label, description: `${TEMPLATES.help} ${info.options.templatesDir || TEMPLATES.none}`, section }];
      }),
  );
}

function knowledgeRows(binary: KnowledgeBinary, config: KnowledgeConfig | undefined): Row[] {
  const text = binaryText(binary);
  const program = { id: 'program', title: 'codebase-memory-mcp', description: [text.summary, text.problem, text.newer, text.path].filter(Boolean).join(' · ') };
  // CBM's settings show only while the program is there and new enough.
  if (!binary.found?.ok || !config) return [program];
  return [program, ...knowledgeFields(config.keys).map((field) => ({ id: field.key, title: field.label, description: field.help }))];
}

function improverRows({ settings }: PromptImproverInfo): Row[] {
  const custom = !!settings.template;
  const row = (id: keyof typeof IMPROVER, description = ''): Row => ({ id, title: IMPROVER[id].label, description });
  return [
    row('enabled', IMPROVER_INTRO),
    row('confirm', IMPROVER.confirm.help),
    row('engine', IMPROVER.engine.help),
    row('context'),
    row('turns', IMPROVER.turns.help),
    row('models', IMPROVER.models.help),
    row('timeout', IMPROVER.timeout.help),
    row('template', `${templateOwner(custom)}. ${IMPROVER.template.help}`),
    ...(custom ? [row('reset')] : []),
  ];
}
