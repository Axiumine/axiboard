// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { toLocalInputValue } from '@axiboard/shared/snooze';

// A date and time in a text field, in the device's own time and to the minute: 2027-01-09 10:30.

export const TIME_SHAPE = 'YYYY-MM-DD HH:MM';

export const timeText = (date: Date): string => toLocalInputValue(date).replace('T', ' ');

/** The time the text says, or null for one that is not there. */
export function pickedTime(text: string): Date | null {
  const parts = /^(\d{4})-(\d{1,2})-(\d{1,2})[ T](\d{1,2}):(\d{2})$/.exec(text.trim());
  if (!parts) return null;
  const [, year, month, day, hour, minute] = parts.map(Number);
  const date = new Date(year, month - 1, day, hour, minute);
  return date.getMonth() === month - 1 && date.getDate() === day && hour < 24 && minute < 60 ? date : null;
}
