// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A tab of Settings as a list of rows: each setting with its name, its help and its value in words.
import type { GlobalSettingsInfo, HarnessOption } from '@axiboard/shared/remote/dto-review';
import { KEPT_ON, TEMPLATES, TEMPLATES_AFTER, choiceKey, choicesFor, harnessHelp, lastHarnessOn, savedValue, terminalEngineNow, type SettingsField } from '@axiboard/shared/settings-fields';
import { ACCENT_PRESETS } from '@axiboard/shared/settings-model';
import { textOf } from '@axiboard/shared/text-of';
import type { UpdateAction } from '@axiboard/shared/update-text';
import { sectionsOf, type CatalogTab, type SettingsTabKey } from './sections';

/** Where the shared words speak of the window: a terminal tells of no click (ui/alerts.ts). */
const HELP_HERE: Readonly<Record<string, string>> = {
  desktopNotifications: 'Ask your terminal for a notification, and ring its bell, when you are not looking at the session.',
  visibleSessionCount: 'In the side bar, the Sessions list, the Session Overview and the Cards, show up to this many closed sessions of a group before "+ N older".',
  sessionMaxAgeDays: 'In the side bar, the Sessions list, the Session Overview and the Cards, closed sessions older than this are behind "+ N older".',
  notificationsNumber: 'Show the unread notifications, and how many, in the side bar.',
};

/** What Enter does on a row: 'info' shows its value only, 'action' presses it, 'open' leads elsewhere. */
export type SettingRowKind = 'switch' | 'choice' | 'text' | 'info' | 'action' | 'open';

export interface SettingRow {
  readonly id: string;
  readonly tab: SettingsTabKey;
  readonly section: string;
  readonly title: string;
  readonly help: string;
  readonly value: string;
  readonly kind: SettingRowKind;
  /** The setting it changes; none for what is only shown. */
  readonly field?: SettingsField;
  /** The CLI a row of CLI Agents switches. */
  readonly harness?: string;
  /** A switch that stays as it is: the last CLI on. */
  readonly locked?: boolean;
  /** What an 'action' row presses. */
  readonly action?: UpdateAction;
  /** The view an 'open' row leads to. */
  readonly opens?: string;
}

export const onOff = (on: unknown): string => (on ? 'On' : 'Off');

function accentText(color: unknown): string {
  const preset = ACCENT_PRESETS.find((one) => one.color === color);
  return preset ? preset.label : `Custom ${textOf(color)}`;
}

/** A text as one line: several lines say how many they are. */
function textValue(value: unknown): string {
  const text = textOf(value ?? '');
  if (!text) return 'Not set';
  const lines = text.split('\n').length;
  return lines > 1 ? `${lines} lines` : text;
}

/** A value of a setting in words. */
export function valueText(field: SettingsField, value: unknown, info: GlobalSettingsInfo): string {
  switch (field.kind) {
    case 'bool':
      return onOff(value);
    case 'choice':
      return choicesFor(field, info).find((choice) => choice.key === choiceKey(value))?.label ?? textValue(value);
    case 'color':
      return accentText(value);
    default:
      return textValue(value);
  }
}

export const kindOf = (field: SettingsField): SettingRowKind => {
  if (field.kind === 'bool' || field.kind === 'harnesses') return 'switch';
  return field.kind === 'choice' || field.kind === 'color' ? 'choice' : 'text';
};

interface Place {
  readonly tab: CatalogTab;
  readonly section: string;
  readonly info: GlobalSettingsInfo;
}

function harnessRow(field: SettingsField, harness: HarnessOption, { tab, section, info }: Place): SettingRow {
  const off = info.values.disabledHarnesses;
  const locked = lastHarnessOn(info.options.harnesses, off) === harness.id;
  const help = locked ? KEPT_ON : harnessHelp(harness.id);
  return { id: `harness:${harness.id}`, tab, section, title: harness.label, help, value: onOff(!off.includes(harness.id)), kind: 'switch', field, harness: harness.id, locked };
}

function fieldRows(field: SettingsField, place: Place): SettingRow[] {
  const { tab, section, info } = place;
  if (field.kind === 'harnesses') return info.options.harnesses.map((harness) => harnessRow(field, harness, place));
  // The desktop says beside Terminal Engine which one runs the sessions now.
  const help = field.key === 'terminalEngine' ? `${field.help} ${terminalEngineNow(info.options.terminalEngine)}` : (HELP_HERE[field.key] ?? field.help);
  const row: SettingRow = { id: field.key, tab, section, title: field.label, help, value: valueText(field, savedValue(field, info), info), kind: kindOf(field), field };
  if (field.key !== TEMPLATES_AFTER) return [row];
  return [row, { id: 'templates', tab, section, title: TEMPLATES.label, help: TEMPLATES.help, value: info.options.templatesDir ?? TEMPLATES.none, kind: 'info' }];
}

export function catalogRows(tab: CatalogTab, info: GlobalSettingsInfo): SettingRow[] {
  return sectionsOf(tab, info).flatMap(({ section, fields }) => fields.flatMap((field) => fieldRows(field, { tab, section, info })));
}
