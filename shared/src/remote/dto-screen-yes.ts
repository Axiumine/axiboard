// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The questions about the screen of a Mac, which a phone answers with a yes that
// it signs (the desktop's remote-screen-yes.ts).

import type { Confirmation } from './dto';

/** 'sign': this phone may say yes. 'meet': it has to be let in first, at the Mac. 'nothing': this computer takes no such yes. */
type ScreenQuestions = { can: 'sign' | 'meet' | 'nothing'; questions: Confirmation[] };

/** What was signed and the signature, in base64. */
type ScreenSignature = { text: string; signature: string };

export type { ScreenQuestions, ScreenSignature };
