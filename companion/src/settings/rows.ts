// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { APP_NAME, DEVICE, ON_COMPUTER } from '@/shell/words';
import { EXTERNAL_WORDS } from '@axiboard/shared/external-apps';
import { SOURCE_ADDRESS } from '@axiboard/shared/update-text';

// The words of the rows of Settings that are the phone's own (the computer's
// fields have theirs in the shared catalog). The tabs show them and the
// settings search (search.ts) looks through them, so a result says what its
// row says.

/** Voice's last row: a dictation whose text goes nowhere. */
export const VOICE_TRY = { id: 'voice-try', title: 'Try it', description: 'Say something with the microphone here: the computer writes it below. Nothing of it is kept.' };

/** A command's row in the Shortcuts tab. */
export const shortcutRow = ({ id, label, help = '' }: { id: string; label: string; help?: string }) => ({ id: `shortcut:${id}`, title: label, description: help });
/** The Shortcuts tab's last section. */
export const ALL_SHORTCUTS = { title: 'All shortcuts', description: 'These are the keys of the computer. The editor’s own keys, and those of a project’s Files tab, do not change.' };

/** The switch of the apps outside Axiboard, in CLIs. */
export const EXTERNAL_APPS = { id: 'external-apps', title: EXTERNAL_WORDS.allow, description: EXTERNAL_WORDS.allowHelp, section: EXTERNAL_WORDS.section };

/** The Computer tab's rows and buttons. */
export const COMPUTER = {
  computers: 'Computers',
  choose: 'Use which computer?',
  add: 'Add a computer…',
  route: 'Connect through',
  desktopVersion: 'Paired Axiboard',
  mobileVersion: `This ${APP_NAME}`,
  source: 'Source code',
  sourceAddress: SOURCE_ADDRESS,
  licenses: 'Licenses',
  licensesHelp: 'The licence of the app and of the software in it',
  device: `This ${DEVICE} on the computer`,
  addresses: 'Addresses',
  paired: 'Paired',
  screenYes: 'Yes to the screen',
  screenYesHelp: 'A session may look at the screen of the Mac, or use its mouse and keyboard, after a yes that this phone signs with your fingerprint or your face.',
  notifications: 'Session notifications',
  notificationsHelp: 'A notification when a session needs you or finishes, from the computer in use. Tap it to open the session.',
  keepConnected: 'Stay connected in the background',
  keepConnectedHelp: ON_COMPUTER
    ? 'With its window closed the app goes on in the tray (on a Mac, in the Dock), and its notifications keep coming. Off: closing the window ends both.'
    : 'Holds the connection to the computer while the app is in the background, with a notification that says so. Uses more battery. Off: notifications may stop soon after you leave the app.',
  notificationsBlocked: 'Android does not let this app show notifications. While the app is open, a banner at the top says when a session needs you.',
  openSystemSettings: "Open the app's system settings",
  reconnect: 'Reconnect now',
  forget: 'Forget this computer',
} as const;

export const desktopVersionText = (version: string | null | undefined): string => (version ? `version ${version}` : 'not connected');
export const mobileVersionText = (version: string | null): string => (version ? `version ${version}` : 'unknown');
export const addressesText = (desktop: { addresses: string[]; port: number }): string => `${desktop.addresses.join(', ')} (port ${desktop.port})`;
export const pairedText = (desktop: { pairedAt: number }): string => new Date(desktop.pairedAt).toLocaleString();

export { IMPROVER, IMPROVER_INTRO, templateOwner } from '@axiboard/shared/prompt-improver-rows';
