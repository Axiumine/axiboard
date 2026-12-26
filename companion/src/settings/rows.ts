// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { APP_NAME, DEVICE, ON_COMPUTER } from '@/shell/words';

// The words of the rows of Settings that are the phone's own (the computer's
// fields have theirs in the shared catalog). The tabs show them and the
// settings search (search.ts) looks through them, so a result says what its
// row says.

/** Under a CLI's switch, as the desktop says it. */
export const harnessHelp = (id: string): string => `Scan for ${id} sessions, show them, and offer it when starting one`;

/** Voice's last row: a dictation whose text goes nowhere. */
export const VOICE_TRY = { id: 'voice-try', title: 'Try it', description: 'Say something with the microphone here: the computer writes it below. Nothing of it is kept.' };

export const TEMPLATES = {
  label: 'Project Templates',
  help: 'One folder per template, each with a template.json and the files a new project starts with. Add a folder to add a template.',
  none: 'No templates folder on the computer.',
} as const;

/** The Computer tab's rows and buttons. */
export const COMPUTER = {
  computers: 'Computers',
  choose: 'Use which computer?',
  add: 'Add a computer…',
  route: 'Connect through',
  desktopVersion: 'Paired Axiboard',
  mobileVersion: `This ${APP_NAME}`,
  source: 'Source code',
  sourceAddress: 'github.com/Axiumine/axiboard',
  licenses: 'Licenses',
  licensesHelp: 'The licence of the app and of the software in it',
  device: `This ${DEVICE} on the computer`,
  addresses: 'Addresses',
  paired: 'Paired',
  notifications: 'Session notifications',
  notificationsHelp: 'A notification when a session needs you or finishes, from the computer in use. Tap it to open the session.',
  keepConnected: 'Stay connected in the background',
  keepConnectedHelp: ON_COMPUTER
    ? 'With its window closed the app goes on in the tray (on a Mac, in the Dock), and its notifications keep coming. Off: closing the window ends both.'
    : 'Holds the connection to the computer while the app is in the background, with a notification that says so. Uses more battery. Off: notifications may stop soon after you leave the app.',
  notificationsBlocked: 'Android does not let this app show notifications. While the app is open, a banner at the top says when a session needs you.',
  openSystemSettings: 'Open the app\'s system settings',
  reconnect: 'Reconnect now',
  forget: 'Forget this computer',
} as const;

export const desktopVersionText = (version: string | null | undefined): string => (version ? `version ${version}` : 'not connected');
export const mobileVersionText = (version: string | null): string => (version ? `version ${version}` : 'unknown');
export const addressesText = (desktop: { addresses: string[]; port: number }): string => `${desktop.addresses.join(', ')} (port ${desktop.port})`;
export const pairedText = (desktop: { pairedAt: number }): string => new Date(desktop.pairedAt).toLocaleString();

export const IMPROVER_INTRO = 'The ✦ button beside “/” in a session rewrites the prompt you are writing, with the commands, skills and MCP servers the session has. The computer runs the CLI you are signed in to, once and out of sight, on your subscription. Nothing is sent for you.';

/** The Prompt Improver tab's rows. */
export const IMPROVER = {
  enabled: { label: 'Prompt improver' },
  confirm: { label: 'Ask before improving', help: 'A question before each run.' },
  engine: { label: 'CLI that rewrites', help: 'The commands and skills offered are always those of the session the prompt is for.' },
  context: { label: 'Context' },
  turns: { label: 'Last turns', help: 'Messages of the conversation that go with the prompt.' },
  models: { label: 'Models', help: 'As each CLI names them. Empty: the CLI\'s default.' },
  timeout: { label: 'Time limit', help: 'Seconds before a run is stopped.' },
  template: { label: 'Improver prompt', help: 'The instructions the CLI follows. The context the app adds after it is not shown.' },
  reset: { label: 'Reset the improver prompt to the default' },
} as const;

/** Whose the improver prompt is. */
export const templateOwner = (custom: boolean): string => (custom ? 'Yours' : 'The default one');
