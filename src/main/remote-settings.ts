// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The app's global settings, and codebase-memory-mcp's (CBM) settings, for a
// paired phone: which channels a phone may call (remote-api.js), and the event
// it hears. settings-patch.js and the shared model (shared's settings-model)
// check every value again, so this file only checks the shape of each
// parameter. Parameters are positional, in the order of the IPC handlers in
// main.js.
//
// What a phone may do here: read the global settings with the options its
// fields need (get-global-settings), save a patch of them
// (set-global-settings, the same patch as the desktop panel), read CBM's
// program and settings, and change the CBM settings the shared catalog lists,
// and read and change one folder's own settings (get-folder-settings and
// set-folder-settings: the desktop's Folder Settings, whose key is
// 'project:<folder>' and no other).
//
// It may also update Axiboard (app-updates.ts): read where the update is, look
// for one, download it and restart into it. The restart is confirmed on the
// phone, so it must say so (`true`); unsaved text still asks on the computer.
//
// What this changes for security: a paired phone can now change the Pre-launch
// Command, the Projects Folder, the permission mode and the sandbox. That is
// no new power: a paired phone already types into terminals (terminal-input)
// and starts sessions.
//
// Still desktop-only: whether sessions may look at the screen, and the
// computer's microphone: its keys, which one it is, always listening
// (COMPUTER_ONLY); get-setting and set-setting of any other key; a CBM program
// of the device's choosing (set-knowledge-global, knowledge-pick-binary; a
// device picks among those found, remote-knowledge.ts), the Lens (ui_enabled and
// ui_port: a web page on the desktop, without a login) and
// open-path (which opens the Finder).

import { allow, allowEvent } from './remote-api';
// The installers of the Commands palette, their settings and the use of the skills: listed with the app's settings.
import './remote-installers';
import { isPath } from './remote-checks';
import { fieldsOf } from '../common/unknown-values';
// The shared settings model is still a plain script (the page loads it too).
const { COMPUTER_ONLY, KNOWLEDGE_CONFIG_FIELDS } = require('../../shared/src/settings-model') as { COMPUTER_ONLY: readonly string[]; KNOWLEDGE_CONFIG_FIELDS: Array<{ key: string }> };

const isText =
  (max: number) =>
  (v: unknown): boolean =>
    typeof v === 'string' && v.length <= max;
const isPlainObject = (v: unknown): boolean => !!v && typeof v === 'object' && !Array.isArray(v);
const oneOf =
  (values: unknown[]) =>
  (v: unknown): boolean =>
    values.includes(v);
/** A JSON value no larger than `max` bytes. */
const smallJson =
  (max: number) =>
  (v: unknown): boolean => {
    try {
      return Buffer.byteLength(JSON.stringify(v)) <= max;
    } catch {
      return false;
    }
  };

// The values are checked by the patch; here only the shape, and a size well
// above the longest field (a command, a path, a prompt).
const MAX_PATCH_BYTES = 64 * 1024;
const isPatch = (v: unknown): boolean => isPlainObject(v) && smallJson(MAX_PATCH_BYTES)(v);
/**
 * What a patch of a phone may not hold: what is for who sits at the computer to
 * say, and the speech engine, which has a method of its own (use-speech-engine,
 * remote-speech.ts): saved here, it could open the computer's microphone.
 */
const NOT_IN_A_PATCH: readonly string[] = [...COMPUTER_ONLY, 'voiceEngine'];
const isGlobalPatch = (v: unknown): boolean => isPatch(v) && !NOT_IN_A_PATCH.some((key) => key in fieldsOf(v));

const FOLDER_KEY = 'project:';
const isFolderKey = (v: unknown): boolean => typeof v === 'string' && v.length <= 4096 && v.startsWith(FOLDER_KEY) && isPath(v.slice(FOLDER_KEY.length));

allow('get-folder-settings', [isFolderKey], { channel: 'get-setting' });
allow('set-folder-settings', [isFolderKey, isPatch], { channel: 'patch-setting' });
allow('get-global-settings', []);
allow('set-global-settings', [isGlobalPatch]);
allow('get-knowledge-binary', []);
allow('get-knowledge-config', []);
allow('set-knowledge-config', [oneOf(KNOWLEDGE_CONFIG_FIELDS.map((field) => field.key)), isText(64)]);
allow('updater-state', []);
allow('updater-check', []);
allow('updater-download', []);
allow('updater-install', [oneOf([true])]);
// A project's language servers (the desktop's project Settings): which it uses, and the switch for the whole app.
allow('get-language-servers', []);
allow('set-language-servers', [oneOf([true, false])]);
allow('lsp-project-servers', [isText(200)]);
allow('lsp-detect', [isText(200)]);
allow('set-project-lsp-server', [isText(200), isText(100), oneOf([true, false])]);
allowEvent('global-settings-changed');
