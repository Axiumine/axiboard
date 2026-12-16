// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The islands bundle of notifications.html: the notification center in a
// window of its own.
import { installBridge } from '../state/bridge';
import { installNotificationsWindow } from '../views/notifications/install';

installBridge();
installNotificationsWindow();
