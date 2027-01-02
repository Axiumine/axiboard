// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Settings › CLIs › While you are away, as the desktop's: the quota reserve by day and at night, the night's hours, what
// is done with unread usage and the morning summary, each saved as it is changed, and the queue to look at.
import { AWAY_WORDS } from '@axiboard/shared/agents-away-unattended';
import type { UnattendedSettings } from '@axiboard/shared/remote/dto-agents-unattended';
import type { DesktopEvent } from '@axiboard/shared/remote/events';
import type { SaveNote } from '@axiboard/shared/settings-fields';
import type { Link } from '../../link/link';
import { accepted } from '../../ui/attempt';
import type { Dialogs } from '../../ui/contract';
import { settingsOf } from '../away/settings-model';
import type { PressDeps, SettingRow } from './rows';
import { noted } from './store';

export const AWAY_EVENTS: readonly DesktopEvent[] = ['unattended-changed'];

type Key = keyof UnattendedSettings;

const current = async (link: Link): Promise<UnattendedSettings> => accepted(await link.request('get-unattended-settings'));

/** null when the engine has no work that runs while nobody is there. */
export async function readAway(link: Link): Promise<UnattendedSettings | null> {
  return link.has('get-unattended-settings') ? await current(link) : null;
}

const UNREAD: Readonly<Record<UnattendedSettings['unread'], string>> = { start: AWAY_WORDS.unreadStart, hold: AWAY_WORDS.unreadHold };

const percent = (value: number): string => (value ? `${value}%` : '0% (off)');

interface Line {
  readonly key: Key;
  readonly title: string;
  readonly help: string;
  readonly value: string;
}

const linesOf = (settings: UnattendedSettings): Line[] => [
  { key: 'reserveDay', title: AWAY_WORDS.byDay, help: AWAY_WORDS.byDayText, value: percent(settings.reserveDay) },
  { key: 'reserveNight', title: AWAY_WORDS.atNight, help: AWAY_WORDS.atNightText, value: percent(settings.reserveNight) },
  { key: 'nightFrom', title: AWAY_WORDS.nightBegins, help: `${AWAY_WORDS.nightHours}: HH:MM`, value: settings.nightFrom },
  { key: 'nightTo', title: AWAY_WORDS.nightEnds, help: `${AWAY_WORDS.nightHours}: HH:MM`, value: settings.nightTo },
  { key: 'unread', title: AWAY_WORDS.unread, help: '', value: UNREAD[settings.unread] },
  { key: 'morningAt', title: AWAY_WORDS.morning, help: AWAY_WORDS.morningText, value: settings.morningAt || 'Off' },
];

function ask(dialogs: Dialogs, { key, title, help }: Line, settings: UnattendedSettings): Promise<string | null> {
  const initial = String(settings[key]);
  if (key !== 'unread') return dialogs.prompt({ title, label: help, verb: 'save', initial });
  const choices = Object.entries(UNREAD).map(([id, words]) => ({ id, title: words }));
  return dialogs.pick({ title, choices, initial });
}

/** The settings as texts, which is what views/away/settings-model reads with the rules of each value. */
const textsOf = ({ reserveDay, reserveNight, nightFrom, nightTo, unread, morningAt }: UnattendedSettings) => ({ reserveDay: String(reserveDay), reserveNight: String(reserveNight), nightFrom, nightTo, unread, morningAt });

/** Saves one setting over what is in force by then; a value that cannot be one says why. */
async function save(link: Link, key: Key, typed: string): Promise<SaveNote | null> {
  const now = await current(link);
  const read = settingsOf({ ...textsOf(now), [key]: typed });
  if ('error' in read) return read;
  if (read.settings[key] === now[key]) return null;
  return noted(async () => accepted(await link.request('save-unattended-settings', read.settings)));
}

function rowOf(line: Line, settings: UnattendedSettings): SettingRow {
  const press = async ({ link, dialogs }: PressDeps): Promise<SaveNote | null> => {
    const typed = await ask(dialogs, line, settings);
    return typed === null ? null : await save(link, line.key, typed);
  };
  return { id: `away:${line.key}`, tab: 'agents', section: AWAY_WORDS.away, title: line.title, help: line.help, value: line.value, kind: 'action', press };
}

const queueRow = (): SettingRow => ({ id: 'away:queue', tab: 'agents', section: AWAY_WORDS.away, title: AWAY_WORDS.queue, help: 'What was handed over for tonight and the sessions that wait.', value: '', kind: 'open', opens: 'away.main' });

export function awayRows(settings: UnattendedSettings | null | undefined): SettingRow[] {
  return settings ? [...linesOf(settings).map((line) => rowOf(line, settings)), queueRow()] : [];
}
