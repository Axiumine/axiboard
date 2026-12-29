// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What a piece of text means, which the theme turns into a colour. A state is never told by the colour alone.
import type { Theme } from './theme';

export type Tone = 'text' | 'muted' | 'accent' | 'danger' | 'warning' | 'ok' | 'info';

export const colorOf = (theme: Theme, tone: Tone | undefined): string => theme[tone ?? 'text'];
