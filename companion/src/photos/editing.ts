// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { create } from 'zustand';

import type { PendingAttachment } from '@/sessions/attachments';
import { keepJpeg } from './keep';

// Photos on their way to a session can be cropped and drawn on first: whoever
// has them asks here, the editor at the app's root (components/photos) shows
// them, and gives back the ones to send.

type Job = {
  id: number;
  photos: PendingAttachment[];
  /** Just taken or chosen: closing the editor leaves them out. Else they are attached already, and it leaves them as they were. */
  fresh: boolean;
  done: (photos: PendingAttachment[] | null) => void;
};

export const usePhotoEditing = create<{ job: Job | null }>(() => ({ job: null }));

let nextId = 1;

/** The photos as the user leaves them; null when the editor is closed without them. One edit at a time: meanwhile others go as they are. */
export function editPhotos(photos: PendingAttachment[], { fresh }: { fresh: boolean }): Promise<PendingAttachment[] | null> {
  if (!photos.length || usePhotoEditing.getState().job) return Promise.resolve(photos);
  return new Promise((resolve) => {
    usePhotoEditing.setState({
      job: {
        id: nextId++,
        photos,
        fresh,
        done: (edited) => {
          usePhotoEditing.setState({ job: null });
          resolve(edited);
        },
      },
    });
  });
}

/** The pictures a page can draw on every phone (an iPhone's HEIC is a JPEG by the time it is attached). */
export const canEdit = ({ mimeType }: Pick<PendingAttachment, 'mimeType'>): boolean => /^image\/(jpeg|png|webp)$/.test(mimeType ?? '');

// --- What goes to the page and comes back (scripts/photo-page/page.ts) ---

export type PhotoTool = 'crop' | 'pen' | 'arrow' | 'circle' | 'box';

export type PageMessage = { type: 'ready' } | { type: 'shown' | 'failed' | 'saved'; key: string } | { type: 'state'; key: string; canUndo: boolean; canRedo: boolean; edited: boolean; cropped: boolean } | { type: 'part'; key: string; data: string };

export function parseMessage(text: string): PageMessage | null {
  try {
    const value = JSON.parse(text);
    return value && typeof value === 'object' && typeof value.type === 'string' ? value : null;
  } catch {
    return null;
  }
}

/** A call of the page's, as a script to run in it. */
export const call = (name: string, ...args: unknown[]): string => `window.ax.${name}(${args.map((arg) => JSON.stringify(arg)).join(',')});true;`;

// A script of many megabytes is more than some phones' WebView takes at once.
const PIECE = 512 * 1024;

/** The scripts that give the page a photo. */
export function photoScripts(key: string, type: string, base64: string): string[] {
  const scripts = [call('begin', key, type)];
  for (let i = 0; i < base64.length; i += PIECE) scripts.push(call('part', key, base64.slice(i, i + PIECE)));
  scripts.push(call('end', key));
  return scripts;
}

/** An edited photo as a file of its own, with the name it had, as a JPEG. */
export async function keepEdited(photo: PendingAttachment, base64: string): Promise<PendingAttachment> {
  const { uri, size } = await keepJpeg(base64);
  return { uri, name: `${photo.name.replace(/\.[^.]*$/, '') || 'photo'}.jpg`, mimeType: 'image/jpeg', size };
}
