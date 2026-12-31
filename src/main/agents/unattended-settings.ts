// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The settings of the unattended work: the quota reserve with its hours, and the time of the morning summary. Kept as
// one setting of their own; every value is read with a check, as a window wrote it.

import type { UnattendedSettings } from '../../common/ipc/agents-unattended-api';
import { fieldsOf } from '../../common/unknown-values';

const KEY = 'unattended';

export const UNATTENDED_DEFAULTS: UnattendedSettings = { reserveDay: 0, reserveNight: 0, nightFrom: '22:00', nightTo: '07:00', unread: 'start', morningAt: '' };

export const CLOCK = /^(?:[01]\d|2[0-3]):[0-5]\d$/;

const percent = (value: unknown, fallback: number): number => (typeof value === 'number' && Number.isInteger(value) && value >= 0 && value <= 100 ? value : fallback);
// nosemgrep: ajinabraham.njsscan.dos.regex_dos.regex_dos -- anchored, a time of five characters, with nothing repeated
const clock = (value: unknown, fallback: string): string => (typeof value === 'string' && CLOCK.test(value) ? value : fallback);

/** `value` over `base`, each part only when it is one that can be. */
export function unattendedSettings(value: unknown, base: UnattendedSettings = UNATTENDED_DEFAULTS): UnattendedSettings {
  const given = fieldsOf(value);
  return {
    reserveDay: percent(given.reserveDay, base.reserveDay),
    reserveNight: percent(given.reserveNight, base.reserveNight),
    nightFrom: clock(given.nightFrom, base.nightFrom),
    nightTo: clock(given.nightTo, base.nightTo),
    unread: given.unread === 'start' || given.unread === 'hold' ? given.unread : base.unread,
    morningAt: given.morningAt === '' ? '' : clock(given.morningAt, base.morningAt),
  };
}

export interface SettingStore {
  getSetting: (key: string) => unknown;
  setSetting: (key: string, value: unknown) => unknown;
}

export const readUnattended = (db: Pick<SettingStore, 'getSetting'>): UnattendedSettings => unattendedSettings(db.getSetting(KEY));

export function saveUnattended(db: SettingStore, change: unknown): UnattendedSettings {
  const next = unattendedSettings(change, readUnattended(db));
  db.setSetting(KEY, next);
  return next;
}

/** The minutes after midnight of "HH:MM". */
export const minutesOf = (time: string): number => Number(time.slice(0, 2)) * 60 + Number(time.slice(3, 5));
