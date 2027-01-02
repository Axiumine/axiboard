// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { TextInput } from 'react-native';

/** Whether the user is writing somewhere: on a computer it is in-a-field.web.ts. */
export const isInAField = (): boolean => !!TextInput.State.currentlyFocusedInput();
