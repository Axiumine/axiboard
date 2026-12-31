// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import type { Href } from 'expo-router';

import { ON_COMPUTER } from '@/shell/words';

/** Where the app leads with nowhere to go back to: Needs you on a phone, the sessions on a computer. */
export const homeHref = (ON_COMPUTER ? '/' : '/needs') as Href;
