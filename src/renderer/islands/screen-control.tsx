// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The entry of screen-control.html: the frame that says what Axiboard does with
// the mouse and the keyboard.
import { installBridge } from '../state/bridge';
import { installControlFrame } from '../views/screen-control/island';

installBridge();
installControlFrame();
