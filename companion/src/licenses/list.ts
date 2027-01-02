// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
/** The licences of the app and of the software in it: on a computer, what only Axiboard Remote has too (list.web.ts). */
import { LICENSES as INSTALLED } from './licenses.generated';
import { INSPIRED_BY_ENTRY, type LicenseEntry } from './model';

// The app and its shared modules first.
export const LICENSES: readonly LicenseEntry[] = [...INSTALLED.slice(0, 2), INSPIRED_BY_ENTRY, ...INSTALLED.slice(2)];
