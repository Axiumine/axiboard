// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Who the voice is to the rest of the app: no session, but the user speaking.
// It asks, and is written in the log of changes, under an id no session has.

import { originId } from '../../../shared/src/session-origin';

export const VOICE_ID = originId('voice');
export const VOICE_NAME = 'Voice';
