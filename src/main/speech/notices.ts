// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Who made the speech models, and under which licence each may be used. They
// are no part of the app, so its third-party notices do not have them: About &
// licenses shows this text beside those.
import { ENGINES, VOICE_DETECTOR_LICENSE } from './catalog';
import type { ModelLicense } from './catalog';

const HEADING = `The speech models of dictation

Axiboard does not include them. It downloads the one you ask for, with the voice detector they all need, from the
pages below. Each comes under its own licence. Those that were converted are in the GGUF format, and are otherwise
unchanged; TinyASR's are as its authors give them.
`;

const entry = (name: string, license: ModelLicense): string => `${name}\nLicense: ${license.name}, ${license.url}\n${license.credit}\n${license.page}\n`;

export const modelNotices = (): string => [HEADING, ...ENGINES.map(({ name, license }) => entry(name, license)), entry('Silero VAD', VOICE_DETECTOR_LICENSE)].join('\n');
