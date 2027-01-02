// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { INSPIRED_BY, INSPIRED_BY_TITLE } from '@axiboard/shared/inspired-by';

import { APP_NAME, ON_COMPUTER } from '@/shell/words';

/** A licence the app shows: its own, or that of something in it. */
export interface LicenseEntry {
  name: string;
  /** None for what is copied into the app rather than installed. */
  version?: string;
  license: string;
  url?: string;
  text: string;
}

export const licenseTitle = (entry: LicenseEntry): string => (entry.version ? `${entry.name} ${entry.version}` : entry.name);

/** Thanks to the projects that gave an idea; none of their code is in the app. */
export const INSPIRED_BY_ENTRY: LicenseEntry = { name: INSPIRED_BY_TITLE, license: 'None of their code is in the app', text: INSPIRED_BY };

/** The line above the list. */
export const LICENSES_INTRO = `The licence of ${APP_NAME} and of the software in it. ${ON_COMPUTER ? 'Click' : 'Tap'} one to read it.`;
