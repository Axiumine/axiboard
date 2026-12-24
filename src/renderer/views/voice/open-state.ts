// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Whether the voice's panel is on screen in this window: its questions are then
// in it, and not in the corner with the others (confirmations/).
import { ObservableValue } from '../../state/observable';

export const isVoicePanelOpen = new ObservableValue(false);
