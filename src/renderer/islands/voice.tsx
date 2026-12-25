// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The islands bundle of voice.html: the voice in a window of its own.
import { installBridge } from '../state/bridge';
import { installVoiceWindow } from '../views/voice/island';

installBridge();
installVoiceWindow();
