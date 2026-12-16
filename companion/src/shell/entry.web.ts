// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import './start';
import '@/computer/page-look';
import { OWN_WINDOW } from './own-window';

// Not an import, which would always run: a window of its own has no screens to start.
// eslint-disable-next-line @typescript-eslint/no-require-imports
if (OWN_WINDOW === null) require('expo-router/entry');
