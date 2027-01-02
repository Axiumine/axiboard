// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The session chosen in the Sessions tab of a project's own window.
import { ObservableValue } from '../../state/observable';

export const windowSession = new ObservableValue<string | null>(null);
