// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the message viewer and the project page call of the stopped session's panel, which imports both: given by
// app/wire/sessions.ts.
import { seam } from '../../state/seam';
import type * as StoppedSessions from './stopped-session';

export type StoppedPanel = Pick<typeof StoppedSessions, 'hideStoppedSession' | 'selectSession'>;

export const [stoppedPanel, setStoppedPanel] = seam<StoppedPanel>('the stopped session panel');
