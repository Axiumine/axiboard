// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the app's own page may use of this computer: the camera (the pairing
// code), the microphone (dictation), the clipboard and the full screen. Not
// what is framed in it, the terminal's and the editor's pages: those have none
// of it. GitHub's page has rules of its own (web-pages.ts).

const PERMISSIONS = new Set(['media', 'clipboard-read', 'clipboard-sanitized-write', 'fullscreen']);

export interface Asking {
  permission: string;
  /** Whether it is the page of one of the app's windows, and not a frame in it or another page. */
  isOwnPage: boolean;
  /** Of `media`: what is asked for. */
  mediaTypes?: readonly string[];
}

/** Whether the page may have it, and whether the system has to allow the microphone too. */
export function pagePermission({ permission, isOwnPage, mediaTypes = [] }: Asking): 'no' | 'yes' | 'ask-for-microphone' {
  if (!isOwnPage || !PERMISSIONS.has(permission)) return 'no';
  return permission === 'media' && mediaTypes.includes('audio') ? 'ask-for-microphone' : 'yes';
}

/** Where a system lets the user allow the microphone; Linux has no such place. */
export const MICROPHONE_SETTINGS: Partial<Record<string, string>> = {
  darwin: 'x-apple.systempreferences:com.apple.preference.security?Privacy_Microphone',
  win32: 'ms-settings:privacy-microphone',
};
