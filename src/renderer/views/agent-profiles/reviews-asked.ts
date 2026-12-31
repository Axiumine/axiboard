// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Counts the reviews answered in this window: what shows a verdict reads it again.
import { ObservableValue } from '../../state/observable';

export const reviewsAsked = new ObservableValue(0);
