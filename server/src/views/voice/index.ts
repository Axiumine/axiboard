// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import type { ViewDefinition } from '../../ui/contract';
import { VoiceFront } from './front';
import { VoiceView } from './view';

export const VIEWS: readonly ViewDefinition[] = [{ hidden: true, id: 'voice.main', title: 'Voice', scope: 'app', component: VoiceView, front: VoiceFront }];
