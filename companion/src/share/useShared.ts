// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The share a New session screen was opened with: its own copy, so a later share does not change this screen.

import { useState } from 'react';

import { prepareSharedImage, uploadAttachment } from '@/sessions/attachments';
import { randomUUID } from 'expo-crypto';
import { useSharedContent, type SharedContent } from './content';

export function useSharedForScreen(id: string | undefined) {
  const [content, setContent] = useState<SharedContent | null>(() => {
    const waiting = useSharedContent.getState().content;
    return id && waiting?.id === id ? waiting : null;
  });
  const image = content?.kind === 'image' ? content : null;
  return {
    text: content?.kind === 'text' ? content.text : '',
    image,
    removeImage: () => setContent(null),
    /** Puts the image on the computer, in a folder of its own, and gives its path there; null with no image. */
    upload: async (): Promise<string | null> => {
      if (!image) return null;
      const ready = await prepareSharedImage(image);
      return uploadAttachment(`shared-${randomUUID()}`, ready);
    },
    /** The session started: nothing of the share is left. */
    done: () => useSharedContent.getState().put(null),
  };
}
