// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { Alert, Platform } from 'react-native';

export type SaveChoice = 'save' | 'discard' | 'stay';

const LOST = "Your changes will be lost if you don't save them.";

/** What to do with the changes made to `name` before they are left: the desktop's question. */
export function askToSave(name: string): Promise<SaveChoice> {
  const question = `Do you want to save the changes you made to ${name}?`;
  // Android cuts a title after two lines, so there the question is read in the message.
  const [title, message] = Platform.OS === 'android' ? ['Unsaved changes', `${question}\n\n${LOST}`] : [question, LOST];
  return new Promise((resolve) => {
    Alert.alert(
      title,
      message,
      [
        { text: "Don't save", style: 'destructive', onPress: () => resolve('discard') },
        { text: 'Cancel', style: 'cancel', onPress: () => resolve('stay') },
        { text: 'Save', onPress: () => resolve('save') },
      ],
      { cancelable: true, onDismiss: () => resolve('stay') },
    );
  });
}
