// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { TextInput } from 'react-native';
import { KeyboardController } from 'react-native-keyboard-controller';

/** Whether the user is writing: a restart for a new theme must wait. */
export const isTyping = (): boolean => KeyboardController.isVisible() || !!TextInput.State.currentlyFocusedInput();
