// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// prompt-improver-rows.ts — the words of the prompt improver's settings, on the phone and in the terminal.
//
// Shared with the phone app (@axiboard/shared): no DOM, no Node.

const IMPROVER_INTRO = 'The ✦ button beside “/” in a session rewrites the prompt you are writing, with the commands, skills and MCP servers the session has. The computer runs the CLI you are signed in to, once and out of sight, on your subscription. Nothing is sent for you.';

/** The Prompt Improver tab's rows. */
const IMPROVER = {
  enabled: { label: 'Prompt improver' },
  confirm: { label: 'Ask before improving', help: 'A question before each run.' },
  engine: { label: 'CLI that rewrites', help: 'The commands and skills offered are always those of the session the prompt is for.' },
  context: { label: 'Context' },
  turns: { label: 'Last turns', help: 'Messages of the conversation that go with the prompt.' },
  models: { label: 'Models', help: "As each CLI names them. Empty: the CLI's default." },
  timeout: { label: 'Time limit', help: 'Seconds before a run is stopped.' },
  template: { label: 'Improver prompt', help: 'The instructions the CLI follows. The context the app adds after it is not shown.' },
  reset: { label: 'Reset the improver prompt to the default' },
} as const;

/** Whose the improver prompt is. */
const templateOwner = (custom: boolean): string => (custom ? 'Yours' : 'The default one');

export { IMPROVER_INTRO, IMPROVER, templateOwner };
