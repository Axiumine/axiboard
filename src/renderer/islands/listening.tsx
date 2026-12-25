// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The islands bundle of listening.html: the little window that has the
// microphone and shows that it is open.
import { installBridge } from '../state/bridge';
import { installListening } from '../views/listening/island';

installBridge();
installListening();
