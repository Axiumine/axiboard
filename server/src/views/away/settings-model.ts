// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The settings of the unattended work as fields of a form, and what the form holds as settings to save. The words and the
// order are the desktop's.
import { AWAY_WORDS } from '@axiboard/shared/agents-away-unattended';
import type { UnattendedSettings } from '@axiboard/shared/remote/dto-agents-unattended';
import type { Field, FormValues } from '../../ui/kit';
import { isClock } from './clock';

export function unattendedFields(settings: UnattendedSettings): Field[] {
  const unread = [
    { id: 'start', title: AWAY_WORDS.unreadStart },
    { id: 'hold', title: AWAY_WORDS.unreadHold },
  ];
  return [
    { kind: 'text', id: 'reserveDay', label: `${AWAY_WORDS.byDay} (${AWAY_WORDS.byDayLabel})`, value: String(settings.reserveDay), help: AWAY_WORDS.byDayText },
    { kind: 'text', id: 'reserveNight', label: `${AWAY_WORDS.atNight} (${AWAY_WORDS.atNightLabel})`, value: String(settings.reserveNight), help: AWAY_WORDS.atNightText },
    { kind: 'text', id: 'nightFrom', label: AWAY_WORDS.nightBegins, value: settings.nightFrom, help: `${AWAY_WORDS.nightHours}: HH:MM` },
    { kind: 'text', id: 'nightTo', label: AWAY_WORDS.nightEnds, value: settings.nightTo },
    { kind: 'choice', id: 'unread', label: AWAY_WORDS.unread, value: settings.unread, choices: unread },
    { kind: 'text', id: 'morningAt', label: AWAY_WORDS.morningLabel, value: settings.morningAt, placeholder: 'off', help: AWAY_WORDS.morningText },
  ];
}

const PERCENT = /^\d{0,3}$/;

/** A percent as written; null when it is none. Empty is 0, off. */
function percentOf(text: string): number | null {
  const value = Number(text);
  return PERCENT.test(text) && value <= 100 ? value : null;
}

/** `values` holds every field shown (Form gives them all). The words of what is wrong, where something is. */
export function settingsOf(values: FormValues): { settings: UnattendedSettings } | { error: string } {
  const text = (id: string): string => String(values[id]).trim();
  const reserveDay = percentOf(text('reserveDay'));
  const reserveNight = percentOf(text('reserveNight'));
  if (reserveDay === null || reserveNight === null) return { error: 'A percent is a number from 0 to 100.' };
  const nightFrom = text('nightFrom');
  const nightTo = text('nightTo');
  const morningAt = text('morningAt');
  if (!isClock(nightFrom) || !isClock(nightTo) || (morningAt !== '' && !isClock(morningAt))) return { error: 'Write a time as HH:MM.' };
  return { settings: { reserveDay, reserveNight, nightFrom, nightTo, unread: values['unread'] === 'hold' ? 'hold' : 'start', morningAt } };
}
