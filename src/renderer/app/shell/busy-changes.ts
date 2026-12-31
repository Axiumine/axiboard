// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Told at each change of which sessions are busy (sessionBusyState, a plain Map), for the views that show it.
import { ObservableValue } from '../../state/observable';

export const busyChanges = new ObservableValue(0);

export const tellBusyChange = (): void => busyChanges.set(busyChanges.get() + 1);
