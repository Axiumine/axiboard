// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What a value of the unattended work's settings may be, and the settings to save from what was written. The words are
// the desktop's.
import type { UnattendedSettings } from '@axiboard/shared/remote/dto-agents-unattended';
import type { FormValues } from '../../ui/kit';
import { isClock } from './clock';

const PERCENT = /^\d{0,3}$/;

/** A percent as written; null when it is none. Empty is 0, off. */
function percentOf(text: string): number | null {
  const value = Number(text);
  return PERCENT.test(text) && value <= 100 ? value : null;
}

/** `values` holds every setting as text, under its name. The words of what is wrong, where something is. */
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
