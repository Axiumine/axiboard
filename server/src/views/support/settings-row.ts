// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Settings › Application › Support, at its end as on the desktop.
import type { SettingRow } from '../settings/rows';

export const supportRow = (): SettingRow => ({ id: 'support.donate', tab: 'application', section: 'Support', title: 'Donate', help: 'Support the work done so far with a donation.', value: '', kind: 'open', opens: 'support.donate' });
